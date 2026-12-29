import type { RunBuildOutput } from './run-build.ts';

/** A commit as people read it. */
export const shortSha = (sha: string): string => sha.slice(0, 7);

/**
 * What the build was compared with. On a pull request that should be the commit its branch starts
 * from: with any other build, or with none, there are changes in the review that the pull request
 * did not make, so that is a warning.
 */
export function baselineLine(output: RunBuildOutput): string | null {
  const { baselineBuild, baselineBuildId, request } = output;
  const { mergeBaseSha, ancestors, olderAncestors, trigger } = request;
  if (baselineBuildId === null) {
    return trigger === 'main'
      ? 'baseline: none yet'
      : 'warning: there is no build to compare with, so every story is new: run targus on the ' +
          'default branch first';
  }
  if (baselineBuild === null) return null;
  const named = `build #${baselineBuild.number} (${shortSha(baselineBuild.sha)})`;
  if (trigger === 'main' || baselineBuild.sha === mergeBaseSha) return `baseline: ${named}`;
  const behind = [...ancestors, ...olderAncestors].indexOf(baselineBuild.sha) + 1;
  if (mergeBaseSha === null || behind === 0) {
    return `warning: no commit this branch starts from has a finished build, so it is compared with ${named}, an earlier one of its own`;
  }
  const commits = behind === 1 ? '1 commit' : `${behind} commits`;
  return (
    `warning: ${shortSha(mergeBaseSha)}, where this branch starts, has no finished build, so it ` +
    `is compared with ${named}, ${commits} before it. What changed in between shows up here ` +
    'too: run targus on every push to the default branch'
  );
}
