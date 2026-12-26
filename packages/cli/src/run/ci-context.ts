import { CiUrl, TargusError, type BuildTrigger } from '@targus/core';

import { readCiJob, type CiEnv, type CiJob } from './ci-jobs.ts';

export type { CiEnv } from './ci-jobs.ts';

export interface CiOverrides {
  /** `--branch`: wins over every CI variable. */
  readonly branch?: string | undefined;
  /** `--pr`: wins over every CI variable. */
  readonly pr?: number | undefined;
  /** The project's default branch, or `--base-branch`: a build on it without a PR is `main`. */
  readonly baseBranch: string;
  /** What git says is checked out, used when no CI variable names a branch. */
  readonly gitBranch?: string | null | undefined;
}

export interface CiContext {
  readonly branch: string | null;
  readonly prNumber: number | null;
  readonly trigger: BuildTrigger;
  /**
   * The pull request's own commit, which HEAD is not when the service checks out a merge of it.
   * Null outside a pull request, and when the service does not say.
   */
  readonly commit: string | null;
  /** The CI job, for the build page to link to. */
  readonly url: string | null;
}

/** `--branch`, unless it is empty (a script may pass a variable that is not set), CI's or git's. */
function resolveBranch(job: CiJob, { branch = '', gitBranch }: CiOverrides): string | null {
  const flag = branch.trim();
  return (flag === '' ? undefined : flag) ?? job.branch ?? gitBranch ?? null;
}

/**
 * Branch, PR number, commit and job of the run, from the variables of the CI service it is on
 * (`readCiJob`). Explicit overrides win; git's branch is the last resort. A build on `baseBranch`
 * with no PR is a `main` build, anything else a `pr` build.
 */
export function resolveCiContext(env: CiEnv, overrides: CiOverrides): CiContext {
  const job = readCiJob(env);
  const branch = resolveBranch(job, overrides);
  const prNumber = overrides.pr ?? job.prNumber ?? null;
  return {
    branch,
    prNumber,
    trigger: prNumber === null && branch === overrides.baseBranch ? 'main' : 'pr',
    commit: prNumber === null ? null : (job.commit ?? null),
    url: CiUrl.safeParse(job.url).data ?? null,
  };
}

/** A context that names its branch, as everything that is published has to. */
export type BranchContext = CiContext & { readonly branch: string };

/**
 * The commit a build is for when it is not HEAD: `--sha`, or the pull request's own commit. On a
 * pull request GitHub Actions checks out a merge that is on no branch, so a check on HEAD would
 * never show; when the event file does not name the commit either, there is no right answer.
 */
export function commitUnderTest(
  env: CiEnv,
  { commit }: CiContext,
  sha: string | undefined,
): string | undefined {
  if (sha !== undefined) return sha;
  if (commit !== null) return commit;
  if (/^refs\/pull\/\d+\/merge$/.test(env.GITHUB_REF?.trim() ?? '')) {
    throw new TargusError(
      'bad_request',
      'cannot tell the commit of the pull request: GitHub Actions checked out a merge of it, and ' +
        'the event file (GITHUB_EVENT_PATH) cannot be read. ' +
        'Pass --sha "${{ github.event.pull_request.head.sha }}"',
    );
  }
  return undefined;
}
