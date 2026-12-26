import path from 'node:path';

import { TargusError } from '@targus/core';

import { TargusApiClient } from '../adapters/api-client.adapter.ts';
import { execFileBuffer } from '../adapters/exec.adapter.ts';
import { GitCli, type GitMetadata } from '../adapters/git.adapter.ts';
import { exists, isStorybookUrl } from '../capture/storybook-dir.ts';
import { requireToken, type CliConfig } from '../config.ts';
import { loadProjectConfig, type ProjectConfig } from '../project-config.ts';
import { checkBuiltStorybook } from '../publish/built-storybook.ts';
import { publishStorybook } from '../publish/publish-storybook.ts';
import { checkProject } from '../run/check-project.ts';
import { commitUnderTest, resolveCiContext } from '../run/ci-context.ts';
import { readCiContext, readHeadSha, requireCheckedOut } from '../run/git-info.ts';
import type { TargusApi } from '../run/targus-api.ts';

export interface PublishCommandOptions {
  /** `--storybook`: what `storybook build` wrote, in place of the one the config names. */
  readonly storybook?: string;
  readonly config?: string;
  readonly apiUrl: string;
  readonly branch?: string;
  readonly pr?: number;
  readonly sha?: string;
}

export interface PublishCommandDeps {
  readonly log: (line: string) => void;
  /** Where `storybook-static` is looked for. */
  readonly cwd: string;
  readonly git: GitMetadata;
  readonly createApi: (baseUrl: string, token: string, log: (line: string) => void) => TargusApi;
  readonly loadProjectConfig: (file: string | undefined) => Promise<ProjectConfig | null>;
}

export const defaultPublishDeps: PublishCommandDeps = {
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  cwd: process.cwd(),
  git: new GitCli({ exec: execFileBuffer }),
  createApi: (baseUrl, token, log) => new TargusApiClient({ baseUrl, token, onRetry: log }),
  loadProjectConfig: (file) =>
    loadProjectConfig({ cwd: process.cwd(), ...(file === undefined ? {} : { file }) }),
};

/** Where `storybook build` writes when it is not told otherwise. */
const defaultStorybook = 'storybook-static';

/** A directory, and the flag or config key it came from, for an error to name. */
interface NamedStorybook {
  readonly dir: string;
  readonly setting: string;
}

/** The Storybook the config publishes, else the built one it captures. */
function storybookOfConfig(config: ProjectConfig | null): NamedStorybook | null {
  const published = config?.publish?.storybook;
  if (published !== undefined) return { dir: published, setting: 'publish.storybook' };
  const captured = config?.platforms?.web?.storybook;
  if (captured === undefined || isStorybookUrl(captured)) return null;
  return { dir: captured, setting: 'platforms.web.storybook' };
}

async function namedStorybook(
  { storybook, config }: PublishCommandOptions,
  deps: PublishCommandDeps,
): Promise<NamedStorybook | null> {
  if (storybook === undefined) return storybookOfConfig(await deps.loadProjectConfig(config));
  // The flag needs no config, but one that is asked for has to be there.
  if (config !== undefined) await deps.loadProjectConfig(config);
  return { dir: storybook, setting: '--storybook' };
}

/** The directory to publish: the one that is named, else where `storybook build` writes. */
async function storybookDir(
  options: PublishCommandOptions,
  deps: PublishCommandDeps,
): Promise<string> {
  const named = await namedStorybook(options, deps);
  if (named !== null) {
    await checkBuiltStorybook(named.dir, named.setting);
    return named.dir;
  }
  const dir = path.join(deps.cwd, defaultStorybook);
  if (!(await exists(dir))) {
    throw new TargusError(
      'bad_request',
      `there is no ${defaultStorybook} here: run \`storybook build\` first, or pass ` +
        '--storybook <dir> with the directory it wrote',
    );
  }
  await checkBuiltStorybook(dir, 'the Storybook in');
  return dir;
}

/** `--sha`, which needs no git, else the commit a run would publish: the pull request's, or HEAD. */
async function commitToPublish(
  { sha, pr }: PublishCommandOptions,
  { ci }: CliConfig,
  git: GitMetadata,
): Promise<string> {
  if (sha !== undefined) return sha;
  const head = await readHeadSha(git, ', or pass --sha and --branch');
  const commit = commitUnderTest(ci, resolveCiContext(ci, { pr, baseBranch: '' }), sha);
  if (commit === undefined) return head;
  await requireCheckedOut(git, commit);
  return commit;
}

/**
 * `targus publish`: publish the static Storybook of the commit, which the review UI opens beside
 * the captures (ADR 0052). It needs no capture and sets no check.
 */
export async function runPublish(
  options: PublishCommandOptions,
  config: CliConfig,
  deps: PublishCommandDeps = defaultPublishDeps,
): Promise<void> {
  const token = requireToken(config);
  const dir = await storybookDir(options, deps);
  const { git, log } = deps;
  const sha = await commitToPublish(options, config, git);
  // Which branch is the default makes no difference to a Storybook.
  const { branch, pr } = options;
  const ci = await readCiContext(config.ci, { branch, pr, baseBranch: '' }, git);
  const api = deps.createApi(options.apiUrl, token, log);
  await checkProject(api, options.apiUrl, log);
  await publishStorybook({
    ...{ dir, sha, branch: ci.branch, prNumber: ci.prNumber },
    ...{ api, apiUrl: options.apiUrl, log },
  });
}
