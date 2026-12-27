import type { CurrentProjectResponse } from '@targus/core';

import type { GitMetadata } from '../adapters/git.adapter.ts';
import type { CliConfig } from '../config.ts';
import { causeOf } from '../errors/describe-error.ts';
import { checkProject } from '../run/check-project.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { ok, problem, reasonOf, warning, type Check, type Finding } from './check.ts';

export type Project = CurrentProjectResponse['project'];

export interface ServerCheckInput {
  /** Reads the environment; it throws when a variable is wrong. */
  readonly loadConfig: () => CliConfig;
  readonly createApi: (baseUrl: string, token: string) => TargusApi;
  /** Told the token's project, for the checks after this one. */
  readonly onProject: (project: Project) => void;
}

/** The headline of an error, with its cause, and what to do about it. */
function toFinding(error: unknown, fallback: string): Finding {
  const [what = '', ...rest] = reasonOf(error).split('\n');
  const cause = causeOf(error);
  if (cause?.hint !== undefined) return problem(`${what}: ${cause.summary}`, cause.hint);
  const advice = rest.map((line) => line.trim()).join('\n');
  const [headline = what, inline] = what.split(/: (?=export |check |upgrade )/);
  return problem(headline, inline ?? (advice === '' ? fallback : advice));
}

/** Where the web app always has the two lines that set both, also after the first build. */
const tokenSettings = 'the settings of your project on the targus server, under Tokens';

/** The token is set, the server answers, and it knows the token. */
export const checkServer =
  ({ loadConfig, createApi, onProject }: ServerCheckInput): Check =>
  async () => {
    let config: CliConfig;
    try {
      config = loadConfig();
    } catch (error) {
      return toFinding(error, `copy both lines again: they are in ${tokenSettings}`);
    }
    const { apiUrl, token } = config;
    if (token === undefined) {
      const fix =
        `run the two lines in ${tokenSettings}, which set TARGUS_API_URL and TARGUS_TOKEN ` +
        '(`targus capture` works without them)';
      return problem('TARGUS_TOKEN is not set, so no build can be published', fix);
    }
    try {
      const project = await checkProject(createApi(apiUrl, token), apiUrl, () => undefined);
      onProject(project);
      return ok(`the server at ${apiUrl} knows the token: project ${project.name}`);
    } catch (error) {
      return toFinding(error, 'check TARGUS_API_URL, and that the server is running');
    }
  };

/** A commit to publish for, and the history that says what to compare it with. */
export const checkHistory =
  (git: GitMetadata): Check =>
  async () => {
    try {
      await git.headSha();
    } catch {
      const what = 'there is no git commit here, which every build belongs to';
      return problem(what, 'run this in the checkout of your app, with at least one commit');
    }
    if (await git.isShallow()) {
      const what = 'this checkout is a shallow clone, so every story would be reported as new';
      return problem(what, 'git fetch --unshallow');
    }
    return ok('git has the full history');
  };

/** `my-org/my-app` from the URL of a remote, in any of the ways git writes one. */
function repoOf(remoteUrl: string): string | null {
  return /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(remoteUrl)?.[1] ?? null;
}

/** The token is for the project of this repository, not of another one. */
export const checkRepository =
  (project: Project, remoteUrl: string | null): Check =>
  () => {
    const repo = remoteUrl === null ? null : repoOf(remoteUrl);
    if (repo === null || repo.toLowerCase() === project.repo.toLowerCase()) {
      return Promise.resolve(null);
    }
    const what = `the token is for ${project.repo}, and this checkout is ${repo}`;
    const fix = `use a token of the project for ${repo}, unless this is a fork`;
    return Promise.resolve(warning(what, fix));
  };

/** The branch whose builds are the baselines exists. `git ls-remote` exits 2 when it does not. */
export const checkDefaultBranch =
  (project: Project, git: GitMetadata, isOnOrigin: (branch: string) => Promise<boolean>): Check =>
  async () => {
    const { defaultBranch: branch } = project;
    const found =
      (await git.resolveCommit(`origin/${branch}`)) ??
      (await git.resolveCommit(branch)) ??
      ((await isOnOrigin(branch)) ? branch : null);
    if (found !== null) return ok(`the project's default branch, ${branch}, is in this repository`);
    const what = `the project's default branch is ${branch}, which this repository does not have`;
    return problem(what, 'choose the right one in the settings of the project on the server');
  };

/** `branches: [main, "release/*"]` under `push:`, the way init writes it. */
const pushBranches = /^\s*push:\s*\n\s+branches:\s*\[([^\]\n]*)\]/m;

/** The workflow runs on the branch whose builds are the baselines, or there would never be one. */
export const checkWorkflowBranch =
  (project: Project, workflow: { readonly path: string; readonly text: string } | null): Check =>
  () => {
    const listed = pushBranches.exec(workflow?.text ?? '')?.[1];
    if (workflow === null || listed === undefined) return Promise.resolve(null);
    const branches = listed.split(',').map((name) => name.trim().replace(/^['"]|['"]$/g, ''));
    const { defaultBranch: branch } = project;
    // A pattern may cover it: only GitHub can tell.
    if (branches.some((name) => name === branch || name.includes('*')))
      return Promise.resolve(null);
    const what = `${workflow.path} runs on pushes to ${branches.join(', ')}, and the project's default branch is ${branch}: no build would become the baseline`;
    return Promise.resolve(problem(what, `write branches: ["${branch}"] there`));
  };
