/** A build may always lose this many stories without asking. */
const alwaysAllowed = 5;

/**
 * Whether a build lost so many of its baseline's stories that somebody has to confirm it: more than
 * half of them, and more than a handful. That is what a broken `stories` glob looks like, and
 * without the question its check would be green (ADR 0056). Stories are counted per variant.
 */
export function isMassRemoval(removedCount: number, baselineCount: number): boolean {
  return removedCount > alwaysAllowed && removedCount * 2 > baselineCount;
}
