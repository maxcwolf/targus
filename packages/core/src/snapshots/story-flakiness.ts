import type { StoryFlakiness } from '../contracts/quarantine.ts';
import type { Snapshot } from '../contracts/snapshot.ts';

/** One capture of a story, and what it was made for. */
export interface StoryCapture {
  /** The branch or pull request. */
  readonly branch: string;
  /** The branch or pull request, target and device: captures of one line can be compared. */
  readonly line: string;
  readonly snapshot: Pick<Snapshot, 'state' | 'imageHash' | 'baselineHash' | 'diffPixels'>;
}

/**
 * What the story looked like: an image, or that it failed to render. An unchanged one looks like its
 * baseline, whatever noise its own capture has. Null when the snapshot does not tell.
 */
function lookOf({ state, imageHash, baselineHash }: StoryCapture['snapshot']): string | null {
  if (state === 'error') return state;
  if (state === 'unchanged') return baselineHash;
  return state === 'changed' || state === 'new' ? imageHash : null;
}

/** How often a line's looks, in the order they were captured, go back to one from before. */
function countReturns(looks: readonly string[]): number {
  const seen = new Set<string>();
  let previous: string | undefined;
  let returns = 0;
  for (const look of looks) {
    if (look !== previous && seen.has(look)) returns += 1;
    seen.add(look);
    previous = look;
  }
  return returns;
}

function countAllReturns(captures: readonly StoryCapture[]): number {
  const looks = new Map<string, string[]>();
  for (const { line, snapshot } of captures) {
    const look = lookOf(snapshot);
    if (look !== null) looks.set(line, [...(looks.get(line) ?? []), look]);
  }
  return [...looks.values()].reduce((sum, line) => sum + countReturns(line), 0);
}

/**
 * How many of the distances from one baseline are of looks that cannot be the same one with some
 * noise: two images within `noise` pixels of each other are about as far from any third.
 */
function countDistinct(distances: readonly number[], noise: number): number {
  let count = 0;
  let last = -Infinity;
  for (const distance of [...distances].sort((a, b) => a - b)) {
    if (distance - last <= noise) continue;
    count += 1;
    last = distance;
  }
  return count;
}

/**
 * On how many branches the story differed from the same baseline, on each in another way: each
 * branch's newest change counts, and the baseline with the most of them.
 */
function countScattered(captures: readonly StoryCapture[], noise: number): number {
  const byBaseline = new Map<string, Map<string, number>>();
  for (const { branch, snapshot } of captures) {
    const { state, baselineHash, diffPixels } = snapshot;
    if (state !== 'changed' || baselineHash === null || diffPixels === null) continue;
    const branches = byBaseline.get(baselineHash) ?? new Map<string, number>();
    byBaseline.set(baselineHash, branches.set(branch, diffPixels));
  }
  const counts = [...byBaseline.values()].map((found) => countDistinct([...found.values()], noise));
  return Math.max(0, ...counts);
}

const differs = ({ snapshot: { state } }: StoryCapture): boolean =>
  state === 'changed' || state === 'unstable' || state === 'error';

/**
 * How steady a story was. `captures` are oldest first, and `noise` is how many pixels an unchanged
 * story may differ by.
 */
export function storyFlakiness(captures: readonly StoryCapture[], noise: number): StoryFlakiness {
  const captured = captures.filter(
    ({ snapshot }) => snapshot.state !== 'skipped' && snapshot.state !== 'removed',
  );
  return {
    captures: captured.length,
    differed: captured.filter(differs).length,
    steady: captured.length - 1 - captured.findLastIndex(differs),
    unstable: captured.filter(({ snapshot }) => snapshot.state === 'unstable').length,
    returned: countAllReturns(captured),
    scattered: countScattered(captured, noise),
  };
}

/** From how many branches on a story that differs on each in another way looks flaky. */
export const flakyBranches = 3;

/**
 * Whether to say that a story looks flaky. One sign is not enough: a commit that is reverted takes
 * its stories back to an earlier look once, and two pull requests may change one story.
 */
export function looksFlaky({ unstable, returned, scattered }: StoryFlakiness): boolean {
  return unstable + returned >= 2 || scattered >= flakyBranches;
}
