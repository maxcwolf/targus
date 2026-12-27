import { TargusError, type SkipReviewResponse } from '@targus/core';

import { execFileBuffer } from '../adapters/exec.adapter.ts';
import { TargusApiClient } from '../adapters/api-client.adapter.ts';
import { GitCli, type GitMetadata } from '../adapters/git.adapter.ts';
import { requireToken, type CliConfig } from '../config.ts';
import { loadProjectConfig, type ProjectConfig } from '../project-config.ts';
import { shortSha } from '../run/baseline-note.ts';
import { checkProject } from '../run/check-project.ts';
import { commitUnderTest, resolveCiContext } from '../run/ci-context.ts';
import { readHeadSha } from '../run/git-info.ts';
import { resolveChecks, type TargetFlags } from '../run/run-targets.ts';
import type { TargusApi } from '../run/targus-api.ts';

export interface SkipCommandOptions extends Pick<TargetFlags, 'platforms' | 'target'> {
  readonly config?: string;
  readonly apiUrl: string;
  /** Commit whose check passes, instead of the one CI or git names. */
  readonly sha?: string;
}

export interface SkipCommandDeps {
  readonly log: (line: string) => void;
  readonly git: Pick<GitMetadata, 'headSha'>;
  readonly createApi: (baseUrl: string, token: string, log: (line: string) => void) => TargusApi;
  readonly loadProjectConfig: (file: string | undefined) => Promise<ProjectConfig | null>;
}

export const defaultSkipDeps: SkipCommandDeps = {
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  git: new GitCli({ exec: execFileBuffer }),
  createApi: (baseUrl, token, log) => new TargusApiClient({ baseUrl, token, onRetry: log }),
  loadProjectConfig: (file) =>
    loadProjectConfig({ cwd: process.cwd(), ...(file === undefined ? {} : { file }) }),
};

/** What became of the check. A check that nobody can post cannot be required either. */
const outcomes: Record<NonNullable<SkipReviewResponse['notPosted']> | 'posted', string> = {
  posted: 'passes without a capture',
  has_build: 'stays as it is: the commit already has a build',
  no_installation: 'has no check (the project has no GitHub App installation)',
  no_github_app: 'has no check (the server has no GitHub App configured)',
  pending: 'is being set by another request',
  failed: 'could not be set',
};

/** The commit a run would publish: `--sha`, the pull request's own, or HEAD. */
async function commitToSkip(
  options: SkipCommandOptions,
  config: CliConfig,
  { git }: SkipCommandDeps,
): Promise<string> {
  // The branch is not sent, so which one is the default makes no difference here.
  const ci = resolveCiContext(config.ci, { baseBranch: '' });
  return commitUnderTest(config.ci, ci, options.sha) ?? (await readHeadSha(git, ', or pass --sha'));
}

/**
 * `targus skip`: let the checks a run would set pass on this commit without a capture, for a change
 * that cannot affect any story (ADR 0058). No build is made, so later ones keep their baselines.
 */
export async function runSkip(
  options: SkipCommandOptions,
  config: CliConfig,
  deps: SkipCommandDeps = defaultSkipDeps,
): Promise<void> {
  const token = requireToken(config);
  const scopes = resolveChecks(options, await deps.loadProjectConfig(options.config));
  const sha = await commitToSkip(options, config, deps);
  const api = deps.createApi(options.apiUrl, token, deps.log);
  await checkProject(api, options.apiUrl, deps.log);
  const failed: string[] = [];
  for (const scope of scopes) {
    const { check, notPosted } = await api.skipReview({
      ...{ sha, ...scope },
      outcome: 'skipped',
      ciUrl: null,
    });
    deps.log(`${check} on ${shortSha(sha)} ${outcomes[notPosted ?? 'posted']}`);
    if (notPosted === 'failed') failed.push(check);
  }
  if (failed.length > 0) {
    throw new TargusError(
      'internal',
      `GitHub did not take the status of ${failed.join(', ')}: run \`targus skip\` again`,
    );
  }
}
