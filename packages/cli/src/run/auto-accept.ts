import type { CiContext } from './ci-context.ts';

/** `--auto-accept-changes`: on every branch, or on the ones a name or a `*` pattern matches. */
export type AutoAccept = true | string;

function matches(pattern: string, branch: string): boolean {
  const parts = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${parts.join('.*')}$`).test(branch);
}

/**
 * Whether the build of `ci` accepts its own changes (ADR 0058). A pull request from a branch that
 * is called like the default branch is not a build of that branch, and neither is code that may be a
 * fork's of any branch a pattern names (ADR 0066).
 */
export function acceptsChanges(
  flag: AutoAccept | undefined,
  { branch, trigger, isBranchProven }: Pick<CiContext, 'branch' | 'trigger' | 'isBranchProven'>,
  baseBranch: string,
): boolean {
  if (flag === undefined || branch === null) return false;
  if (flag === true) return true;
  return isBranchProven && matches(flag, branch) && (trigger === 'main' || branch !== baseBranch);
}
