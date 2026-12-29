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
   * The code is known to be of this repository's branch of that name. Not so on a fork's pull
   * request, nor in a GitHub Actions job that any event may have started, unless `--branch` says it.
   */
  readonly isBranchProven: boolean;
  /**
   * The pull request's own commit, which HEAD is not when the service checks out a merge of it, or
   * that of the run a `workflow_run` job follows. Null when there is neither, and when the service
   * does not say.
   */
  readonly commit: string | null;
  /** The CI job, for the build page to link to. */
  readonly url: string | null;
}

/**
 * `--branch`, unless it is empty (a script may pass a variable that is not set), CI's or git's.
 *
 * The server takes a build without a pull request that is on the default branch for one of that branch,
 * so code that may be someone else's is on `owner:branch`, as GitHub writes it, or `event:branch`. No
 * branch can have such a name (ADR 0066).
 */
function resolveBranch(
  job: CiJob,
  { branch = '', gitBranch }: CiOverrides,
  prNumber: number | null,
): Pick<CiContext, 'branch' | 'isBranchProven'> {
  const flag = branch.trim();
  if (flag !== '') return { branch: flag, isBranchProven: true };
  const name = job.branch ?? gitBranch ?? null;
  if (job.codeFrom === undefined) return { branch: name, isBranchProven: true };
  const isPlain = name === null || prNumber !== null;
  return { branch: isPlain ? name : `${job.codeFrom}:${name}`, isBranchProven: false };
}

/**
 * Whether the pull request is only one from the default branch, such as one for a release: that makes
 * no other builds of the builds of that branch.
 */
function isAside(job: CiJob, { pr, baseBranch }: CiOverrides, branch: string | null): boolean {
  return pr === undefined && job.isOfOwnBranch === true && branch === baseBranch;
}

/**
 * Branch, PR number, commit and job of the run, from the variables of the CI service it is on
 * (`readCiJob`). Explicit overrides win; git's branch is the last resort. A build on `baseBranch`
 * with no PR is a `main` build, anything else a `pr` build.
 */
export function resolveCiContext(env: CiEnv, overrides: CiOverrides): CiContext {
  const job = readCiJob(env);
  const named = overrides.pr ?? job.prNumber ?? null;
  const { branch, isBranchProven } = resolveBranch(job, overrides, named);
  const prNumber = isAside(job, overrides, branch) ? null : named;
  return {
    branch,
    prNumber,
    trigger: prNumber === null && branch === overrides.baseBranch ? 'main' : 'pr',
    isBranchProven,
    commit: prNumber === null && job.isElsewhere !== true ? null : (job.commit ?? null),
    url: CiUrl.safeParse(job.url).data ?? null,
  };
}

/** A context that names its branch, as everything that is published has to. */
export type BranchContext = CiContext & { readonly branch: string };

/** What to say of a build that would be on the default branch if its code were known to be. */
export function unprovenBranchNote(
  { branch, isBranchProven }: BranchContext,
  baseBranch: string,
): string | null {
  if (isBranchProven || !branch.endsWith(`:${baseBranch}`)) return null;
  return (
    `warning: this job may run the code of a pull request, so its build is on ${branch} and not on ` +
    `${baseBranch}: pass --branch ${baseBranch} if the code is always that branch's`
  );
}

/** The GitHub Actions jobs whose HEAD is not the commit under test, and where that one is named. */
function commitExpression(env: CiEnv): readonly [checkedOut: string, expression: string] | null {
  const pullRequest = 'github.event.pull_request.head.sha';
  if (/^refs\/pull\/\d+\/merge$/.test(env.GITHUB_REF?.trim() ?? '')) {
    return ['a merge of the pull request', pullRequest];
  }
  if (env.GITHUB_EVENT_NAME === 'pull_request_target') return ['the base branch', pullRequest];
  if (env.GITHUB_EVENT_NAME === 'workflow_run') {
    return ['the default branch', 'github.event.workflow_run.head_sha'];
  }
  return null;
}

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
  const named = commitExpression(env);
  if (named === null) return undefined;
  const [checkedOut, expression] = named;
  throw new TargusError(
    'bad_request',
    `cannot tell the commit to publish: GitHub Actions checks out ${checkedOut}, and ` +
      `the event file (GITHUB_EVENT_PATH) cannot be read. Pass --sha "\${{ ${expression} }}"`,
  );
}
