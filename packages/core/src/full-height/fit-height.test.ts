import { describe, expect, it } from 'vitest';

import type { Surface } from '../ports/storybook-channel.ts';
import { fitHeight, hiddenOn, looksTheSame } from './fit-height.ts';

const screen = 852;
const limit = 4743;
/** One pixel of a 3x screen, and what adding thirds up leaves. */
const tolerance = 1 / 3 + 0.01;
/** Storybook pads its container by the safe area. */
const padding = 59 + 34;

interface Hides {
  /** The height of each list's content, and of the part that shows it. */
  readonly lists?: readonly (readonly [content: number, shown: number])[];
  readonly below?: number;
  readonly above?: number;
  readonly modal?: number | null;
}

function surfaceOf(height: number, hides: Hides): Surface {
  return {
    window: { width: 393, height: screen },
    container: { y: 0, width: 393, height },
    lists: (hides.lists ?? []).map(([content, shown]) => ({ content, shown, modal: false })),
    below: Math.max(0, hides.below ?? 0),
    above: Math.max(0, hides.above ?? 0),
    modal: hides.modal ?? null,
  };
}

/**
 * What a story hides when `room` points are left for it, and the height it should get. They are the
 * layouts that were run through React Native's own layout engine for ADR 0071.
 */
const layouts: readonly (readonly [string, (room: number) => Hides, number | null])[] = [
  ['a list', (room) => ({ lists: [[2240, room]] }), 2333],
  ['a plain tall view', (room) => ({ below: 2240 - room }), 2333],
  [
    'two lists that share the height',
    (room) => ({
      lists: [
        [1400, (room - 60) / 2],
        [840, (room - 60) / 2],
      ],
    }),
    2953,
  ],
  [
    'three lists that share the height',
    (room) => ({
      lists: [
        [300, room / 3],
        [1200, room / 3],
        [200, room / 3],
      ],
    }),
    3692,
  ],
  ['a list with a fixed height', () => ({ lists: [[1120, 200]] }), null],
  ['a fixed list in a tall page', (room) => ({ below: 1200 - room, lists: [[1120, 200]] }), 1293],
  ['a list as high as the window', (room) => ({ below: 852 - room, lists: [[2240, 852]] }), 945],
  ['a collapsed accordion', () => ({}), null],
  ['a clipped carousel', () => ({}), null],
  ['content aligned to the bottom', (room) => ({ above: 1500 - room }), 1593],
  ['centred content', (room) => ({ above: (1500 - room) / 2, below: (1500 - room) / 2 }), 1593],
  ['a root that fills its parent', (room) => ({ below: 1500 - room }), 1593],
  ['a decoration that bleeds off', () => ({}), null],
  ['a list under a squeezed header', (room) => ({ lists: [[2600, Math.max(1100, room)]] }), 2693],
  [
    'a squeezed header over a list with a least height',
    (room) => ({ lists: [[1500, Math.max(100, room - 1180)]] }),
    2773,
  ],
  ['a sheet of at most 80%', (room) => ({ lists: [[1740, room * 0.8]] }), 2268],
  ['a list of 50%', (room) => ({ lists: [[1500, room / 2]] }), 3093],
  ['a list that is too long', (room) => ({ lists: [[9000, room]] }), limit],
  ['a list that renders ten screens ahead', (room) => ({ lists: [[room * 11, room]] }), limit],
  ['a list of at most 1200', (room) => ({ lists: [[2000, Math.min(1200, room)]] }), 1293],
];

function fit(hides: (room: number) => Hides, from = screen) {
  const asked: number[] = [];
  const at = (height: number): Surface => surfaceOf(height, hides(height - padding));
  const fitted = fitHeight({
    first: at(from),
    limit,
    tolerance,
    measure: (height) => {
      asked.push(height);
      return Promise.resolve(at(height));
    },
  });
  return { fitted, asked };
}

describe('fitHeight', () => {
  it.each(layouts)('finds the height of %s', async (_name, hides, height) => {
    const { fitted, asked } = fit(hides);
    const found = await fitted;
    expect(found.height).toBe(height);
    expect(found.surface).toEqual(surfaceOf(height ?? screen, hides((height ?? screen) - padding)));
    expect(Math.max(...asked)).toBe(limit);
    expect(asked.length).toBeLessThan(25);
  });

  it.each(layouts)('finds the same height of %s from any start', async (_name, hides, height) => {
    const starts = [600, 700.5, 900];
    const found = await Promise.all(starts.map((from) => fit(hides, from).fitted));
    // A start that shows all there is has no height to find.
    const heights = found.flatMap((fitted) => fitted.height ?? []);
    expect(new Set(heights)).toEqual(new Set(height === null || height < 600 ? [] : [height]));
  });

  it('does not grow a story for what a native Modal hides', async () => {
    const first: Surface = {
      ...surfaceOf(screen, { modal: 40 }),
      lists: [{ content: 1700, shown: 800, modal: true }],
    };
    const found = await fitHeight({
      first,
      limit,
      tolerance,
      measure: () => Promise.resolve(first),
    });
    expect(found.height).toBeNull();
  });

  it('goes by the lists it has found when a taller story has more of them', async () => {
    const measure = (height: number): Promise<Surface> =>
      Promise.resolve(
        surfaceOf(height, {
          lists:
            height < 1500
              ? [[1500, height]]
              : [
                  [1500, height],
                  [500, 200],
                ],
        }),
      );
    const found = await fitHeight({ first: await measure(screen), limit, tolerance, measure });
    expect(found.height).toBe(1500);
  });
});

describe('fitHeight of a list that goes on rendering', () => {
  it('leaves one with a fixed height alone, however much more it gets to hide', async () => {
    let content = 1000;
    const measure = (height: number): Promise<Surface> => {
      content += 500;
      return Promise.resolve(surfaceOf(height, { lists: [[content, 200]] }));
    };
    const found = await fitHeight({ first: await measure(screen), limit, tolerance, measure });

    expect(found.height).toBeNull();
  });
});

describe('looksTheSame', () => {
  const list = (content: number, shown = 700): Surface =>
    surfaceOf(screen, { lists: [[content, shown]] });

  it('does not mind how much more a list has than it shows', () => {
    expect(looksTheSame(list(900), list(5000))).toBe(true);
    expect(looksTheSame(list(600), list(600))).toBe(true);
  });

  it('tells apart what can be seen', () => {
    expect(looksTheSame(list(600), list(650))).toBe(false);
    expect(looksTheSame(list(700), list(900))).toBe(false);
    expect(looksTheSame(list(900), list(900, 710))).toBe(false);
    expect(looksTheSame(list(900), { ...list(900), below: 1 })).toBe(false);
  });
});

describe('fitHeight of a story that is too tall', () => {
  it('says that the limit cut it, also when each of its parts gets a share of a raise', async () => {
    const share = (parts: number) => (room: number) => ({
      lists: Array.from({ length: parts }, () => [9000, room / parts] as const),
    });

    expect(await fit(share(1)).fitted).toMatchObject({ height: limit, atLimit: true });
    expect(await fit(share(4)).fitted).toMatchObject({ height: limit - 1, atLimit: true });
    expect(await fit((room) => ({ below: 2240 - room })).fitted).toMatchObject({ atLimit: false });
  });
});

describe('hiddenOn', () => {
  it('names the most that any part hides, inside a native Modal and outside', () => {
    const surface = surfaceOf(screen, {
      lists: [
        [110, 100],
        [130, 100],
        [50, 100],
      ],
      below: 20,
      above: 5,
      modal: 7,
    });
    expect(hiddenOn(surface)).toEqual({ story: 30, modal: 7 });
    expect(hiddenOn({ ...surface, lists: [{ content: 150, shown: 100, modal: true }] })).toEqual({
      story: 20,
      modal: 50,
    });
    expect(hiddenOn(surfaceOf(screen, {}))).toEqual({ story: 0, modal: 0 });
  });
});
