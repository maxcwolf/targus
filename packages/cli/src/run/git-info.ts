import { TargusError } from '@targus/core';

import { ExecError } from '../adapters/exec.adapter.ts';
import type { GitMetadata } from '../adapters/git.adapter.ts';
import {
  resolveCiContext,
  type BranchContext,
  type CiEnv,
  type CiOverrides,
} from './ci-context.ts';
import { maxAncestors, type RunGitInfo } from './run-build.ts';
import type { RepositoryFiles } from './story-details.ts';

/** Shown when the checkout is shallow; exported so tests and docs can match it. */
export const shallowCloneHelp = [
  'this checkout is a shallow clone, so targus cannot find the merge base with the base branch',
  'or its ancestors, and every story would be reported as new. Fetch the full history: on GitHub',
  'Actions set `fetch-depth: 0` on actions/checkout (`with: { fetch-depth: 0 }`); elsewhere run',
  '`git fetch --unshallow`.',
].join(' ');

/** How many of git's last lines an error repeats: its reason, and the command it suggests. */
const gitLines = 5;

/** What git printed when it failed, on lines of their own; it often says how to fix it. */
function gitSays(error: unknown): string {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (!(cause instanceof ExecError)) continue;
    const said = cause.stderr.split('\n').filter((line) => line.trim() !== '');
    return said
      .slice(-gitLines)
      .map((line) => `\n  git: ${line.trim()}`)
      .join('');
  }
  return '';
}

/** The commit that is checked out. `instead` is how a command that can do without git is told. */
export async function readHeadSha(
  git: Pick<GitMetadata, 'headSha'>,
  instead = '',
): Promise<string> {
  return git.headSha().catch((error: unknown) => {
    const message = `cannot read git HEAD: run targus in a git checkout${instead}${gitSays(error)}`;
    throw new TargusError('bad_request', message, { cause: error });
  });
}

/** The branch that is checked out, or `null` on a detached HEAD. */
async function readBranch(git: Pick<GitMetadata, 'currentBranch'>): Promise<string | null> {
  return git.currentBranch().catch((error: unknown) => {
    const message =
      'cannot tell the branch: run targus in a git checkout, or pass --branch' + gitSays(error);
    throw new TargusError('bad_request', message, { cause: error });
  });
}

/**
 * `resolveCiContext`, asking git for the branch when neither a flag nor CI names it, or an error
 * when git does not either.
 */
export async function readCiContext(
  env: CiEnv,
  overrides: Omit<CiOverrides, 'gitBranch'>,
  git: Pick<GitMetadata, 'currentBranch'>,
): Promise<BranchContext> {
  const named = resolveCiContext(env, overrides);
  const { branch, ...context } =
    named.branch === null
      ? resolveCiContext(env, { ...overrides, gitBranch: await readBranch(git) })
      : named;
  if (branch === null) {
    throw new TargusError('bad_request', 'cannot tell the branch (detached HEAD): pass --branch');
  }
  return { ...context, branch };
}

/**
 * Refuse to publish a checkout as the build of a commit it does not contain. On `pull_request_target`
 * and `workflow_run`, for two, GitHub Actions names the pull request's commit but checks out the base
 * branch, whose stories would pass a check they say nothing about. A shallow clone may hold no more
 * than a merge of the commit, so the parents of HEAD count too.
 */
export async function requireCheckedOut(git: GitMetadata, commit: string): Promise<void> {
  const isKnown = (await git.resolveCommit(commit)) !== null;
  if (isKnown && (await git.mergeBase(commit)) === commit) return;
  if ((await git.headParents()).includes(commit)) return;
  throw new TargusError(
    'bad_request',
    `this checkout does not contain ${commit}, the commit this job is for: check that commit out, ` +
      'or pass --sha with the commit that is checked out',
  );
}

/**
 * A shallow clone's history stops at its boundary commits, and git reports that the same way it
 * reports unrelated histories: no merge base, or an ancestor list cut short. Refuse it.
 */
async function requireFullHistory(git: GitMetadata): Promise<void> {
  if (await git.isShallow()) throw new TargusError('bad_request', shallowCloneHelp);
}

/**
 * The ref to take the merge base against: `origin/<base>` after fetching it, else the local
 * branch. A failed fetch is harmless when one of them already exists (a local checkout with no
 * network or no `origin`), so it is reported with `warn` and the run goes on; with neither, the
 * fetch failure is the error.
 */
async function baseRef(
  git: GitMetadata,
  baseBranch: string,
  warn: (line: string) => void,
): Promise<string> {
  const fetchError = await git.fetchBase(baseBranch).then(
    () => null,
    (error: unknown) => error,
  );
  for (const ref of [`origin/${baseBranch}`, baseBranch]) {
    if ((await git.resolveCommit(ref)) === null) continue;
    if (fetchError !== null) {
      warn(`warning: could not fetch ${baseBranch} from origin; using ${ref}, which may be stale`);
    }
    return ref;
  }
  const why = fetchError === null ? 'origin has no such branch' : 'fetching it from origin failed';
  throw new TargusError(
    'bad_request',
    `cannot find the base branch ${baseBranch}: ${why} and there is no local ${baseBranch}; pass --base-branch${gitSays(fetchError)}`,
    { cause: fetchError ?? undefined },
  );
}

/** What the links to the story files are made from: without it there are none, and the run goes on. */
async function readRepository(git: GitMetadata, sha: string): Promise<RepositoryFiles | null> {
  try {
    return { folder: await git.folder(), files: await git.filesAt(sha) };
  } catch {
    return null;
  }
}

/**
 * sha, merge base with the base branch and its first-parent ancestors (ADR 0004). `sha`
 * (from `--sha`) replaces `HEAD` as the build's commit; the merge base is still that of `HEAD`.
 * `null` merge base means git found no shared history, never that git failed.
 */
export async function readGitInfo(
  git: GitMetadata,
  baseBranch: string,
  sha?: string,
  warn: (line: string) => void = () => undefined,
): Promise<RunGitInfo> {
  const buildSha = sha ?? (await readHeadSha(git));
  await requireFullHistory(git);
  const mergeBaseSha = await git.mergeBase(await baseRef(git, baseBranch, warn));
  const ancestors =
    mergeBaseSha === null ? [] : await git.firstParentAncestors(mergeBaseSha, maxAncestors);
  const repository = await readRepository(git, buildSha);
  return { sha: buildSha, mergeBaseSha, ancestors, repository };
}
