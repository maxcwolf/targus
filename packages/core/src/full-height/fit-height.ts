import type { Surface } from '../ports/storybook-channel.ts';

/** The points of a story that a surface does not show: inside a native Modal, and elsewhere. */
export interface Hidden {
  readonly story: number;
  readonly modal: number;
}

type List = Surface['lists'][number];

const hiddenIn = ({ content, shown }: List): number => Math.max(0, content - shown);

const inStory = ({ lists }: Surface): readonly List[] => lists.filter(({ modal }) => !modal);

/** What `surface` hides, by the part that hides most. */
export function hiddenOn({ lists, below, above, modal }: Surface): Hidden {
  const most = (inModal: boolean): number =>
    Math.max(0, ...lists.filter((list) => list.modal === inModal).map(hiddenIn));
  return { story: Math.max(most(false), below, above), modal: Math.max(most(true), modal ?? 0) };
}

export interface FitHeightInput {
  /** The surface at the height the container has by itself. */
  readonly first: Surface;
  /** The most the container may get, in whole points. */
  readonly limit: number;
  /** Less than this is a rounding of the layout, not content: one image pixel, in points. */
  readonly tolerance: number;
  /** Lay the story out at a height, in whole points, and measure it. */
  readonly measure: (height: number) => Promise<Surface>;
}

export interface FittedHeight {
  /** The height to lay the story out at; null when no height shows more than its own. */
  readonly height: number | null;
  /** The surface at that height. */
  readonly surface: Surface;
  /** The story was still showing more of itself when it got to the limit. */
  readonly atLimit: boolean;
}

/**
 * Whether two surfaces look the same. A list that has more content than it shows may go on to
 * render more of it, for seconds, and nobody sees that.
 */
export function looksTheSame(a: Surface, b: Surface): boolean {
  const visible = (surface: Surface): string =>
    JSON.stringify({
      ...surface,
      lists: surface.lists.map((list) => ({
        ...list,
        content: hiddenIn(list) > 0 ? 'more' : list.content,
      })),
    });
  return visible(a) === visible(b);
}

/**
 * How much less a surface shows of the story than the one at the limit does, by the part where that
 * is most. Of a list it goes by what is shown, since its content may still be growing.
 */
function missing(surface: Surface, atLimit: Surface): number {
  const highest = inStory(atLimit);
  const inLists = inStory(surface).map((list, index) =>
    Math.min(hiddenIn(list), (highest[index]?.shown ?? Infinity) - list.shown),
  );
  return Math.max(0, surface.below - atLimit.below, surface.above - atLimit.above, ...inLists);
}

/** The share of a raise that showed content: other parts of the layout may take the rest. */
const slowestGain = 0.05;

const halfway = (low: number, high: number): number => Math.floor((low + high) / 2);

/**
 * The smallest whole height at which a story shows no less than it does at the limit (ADR 0071).
 * What is hidden even there, such as the rest of a list with a fixed height, cannot be helped. The
 * answer depends on the layout alone, not on the way to it, so it is the same on every run. The
 * limit is tried first, which also makes a virtual list render, and measure, all of its rows.
 */
export async function fitHeight(input: FitHeightInput): Promise<FittedHeight> {
  const { first, limit, tolerance, measure } = input;
  const highest = await measure(limit);
  const missingOn = (surface: Surface): number => {
    const points = missing(surface, highest);
    return points <= tolerance ? 0 : points;
  };
  let tooLow = Math.floor(first.container.height);
  let lacks = missingOn(first);
  if (lacks === 0) return { height: null, surface: first, atLimit: false };
  let enough = limit;
  let best = highest;
  let next = tooLow + Math.ceil(lacks);
  /** How far to go down from a height that fits; null once one was too low, and the two close in. */
  let step: number | null = 1;
  while (enough - tooLow > 1) {
    const height = Math.max(tooLow + 1, Math.min(enough - 1, Math.floor(next)));
    const surface = await measure(height);
    const stillLacks = missingOn(surface);
    if (stillLacks === 0) {
      [enough, best] = [height, surface];
      next = step === null ? halfway(tooLow, enough) : height - step;
      step = step === null ? null : step * 2;
    } else {
      const gain = (lacks - stillLacks) / (height - tooLow);
      if (enough < limit) step = null;
      [tooLow, lacks] = [height, stillLacks];
      const raise = Math.ceil(lacks / Math.min(1, Math.max(slowestGain, gain)));
      next = step === null ? halfway(tooLow, enough) : tooLow + raise;
    }
  }
  // So close to it, a part that gets little of each raise shows less than a pixel more.
  return { height: enough, surface: best, atLimit: (limit - enough) * slowestGain <= tolerance };
}
