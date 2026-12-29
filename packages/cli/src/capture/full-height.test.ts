import { describe, expect, it } from 'vitest';

import { readPngSize, sha256Hex } from './png.ts';
import { FullHeight } from './full-height.ts';
import { plainStory, rowColor, TallApp } from './tall-app.fake.ts';
import { captureTall, wrongRows } from './tall-capture.fake.ts';

describe('a story taller than the screen', () => {
  it('is one image of all of it, and the app is put back', async () => {
    const app = plainStory(800);
    const { story, told } = await captureTall(app);

    expect(story).toMatchObject({
      width: 20,
      height: 1600,
      stable: true,
      attempts: 1,
      clipped: null,
      tall: { points: 800, shots: 6 },
    });
    expect(wrongRows(story.png)).toEqual([]);
    expect(app.heights.at(-1)).toBeNull();
    // One to know the screen by, then two passes over the tiles.
    expect(app.shotCount).toBe(1 + 2 * 6);
    expect(told).toEqual([]);
  });

  it('is the screen when it fits, taken three times, and measured before and after', async () => {
    const app = plainStory(200);
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ height: 600, stable: true, clipped: null });
    expect(story.tall).toBeUndefined();
    const own = { height: null, offset: 0 };
    expect(app.log).toEqual([own, 'shot', 'shot', 'shot', own]);
  });

  it('is the screen when its author wants that, and nothing is measured', async () => {
    const app = plainStory(800);
    const { story } = await captureTall(app, { parameters: { fullHeight: false } });

    expect(story).toMatchObject({ height: 600, clipped: null });
    expect(app.log).toEqual(['shot', 'shot', 'shot']);
  });

  it('is fitted again in each of its variants', async () => {
    const app = plainStory(800);
    const { report } = await captureTall(app, { parameters: { contentSizes: ['ax5'] } });

    expect(report.stories.map(({ variant, height }) => [variant, height])).toEqual([
      ['default', 1600],
      ['ax5', 1600],
    ]);
    expect(app.heights.filter((height) => height === null)).toHaveLength(3);
  });
});

describe('what the system draws over a tall story', () => {
  it('ignores the home indicator at the end of the image, by the size of the screen', async () => {
    const bar = { x: 5, y: 590, width: 10, height: 4 };
    const systemRegions = ({ height }: { height: number }) => (height === 600 ? [bar] : []);
    const { story } = await captureTall(plainStory(800), { systemRegions });

    expect(story.diff?.ignoredRegions).toEqual([{ ...bar, y: 1590 }]);
  });

  it('is told apart from a blank one by the edges of the screen, not of the image', async () => {
    const sizes: unknown[] = [];
    const isBlank = (_png: Uint8Array, size?: object) => {
      sizes.push(size);
      return false;
    };
    await captureTall(plainStory(800), { isBlank });
    await captureTall(plainStory(200), { isBlank });

    expect(sizes).toEqual([{ width: 20, height: 600 }, undefined]);
  });
});

describe('the remote images further down', () => {
  it('are waited for once the story has its height, before it is photographed', async () => {
    const app = plainStory(800);
    await captureTall(app);

    const waits = app.log.flatMap((entry, at) =>
      entry !== 'shot' && entry.awaitImages === true ? [{ ...entry, at }] : [],
    );
    expect(waits).toMatchObject([{ height: 800, offset: 0 }]);
    const shots = app.log.flatMap((entry, at) => (entry === 'shot' ? [at] : []));
    expect(waits[0]?.at).toBeLessThan(shots[1] ?? 0);
  });
});

describe('what a tall image cannot show', () => {
  it('is said of a list with a fixed height, in a page that is shown whole', async () => {
    const lists = [{ content: 1120, shown: 200, modal: false }];
    const app = new TallApp(500, (height) => ({ below: Math.max(0, 500 - height), lists }));
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ height: 1000, clipped: { reason: 'inner', hidden: 920 } });
  });

  it('is said of a fixed list in a page that fits, which stays the screen', async () => {
    const app = new TallApp(200, () => ({ lists: [{ content: 190, shown: 100, modal: false }] }));
    const { story } = await captureTall(app);

    expect(story).toMatchObject({
      height: 600,
      attempts: 1,
      clipped: { reason: 'inner', hidden: 90 },
    });
    expect(story.tall).toBeUndefined();
    expect(app.heights.at(-1)).toBeNull();
  });

  it('is said of a native Modal, which does not grow, nor what is behind it', async () => {
    const app = new TallApp(300, () => ({
      below: 40,
      modal: 0,
      lists: [{ content: 670, shown: 600, modal: true }],
    }));
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ height: 600, clipped: { reason: 'modal', hidden: 70 } });
    expect(app.heights).toEqual([null]);
  });

  it('is said of a story without an end, which stops at the limit', async () => {
    const endless = (height: number) => ({
      lists: [{ content: 5000, shown: height / 10, modal: false }],
    });
    const { story } = await captureTall(new TallApp(9000, endless));

    expect(story).toMatchObject({
      stable: true,
      clipped: { reason: 'limit', hidden: 4181 },
      tall: { points: 8187 },
    });
  });
});

describe('an image that would be too large to store', () => {
  it('is that of the screen instead, which says that the story is cut', async () => {
    const { surface, screenshot } = plainStory(800);
    const sleep = () => Promise.resolve();
    const onNotMeasured = () => undefined;
    const deps = { surface, driver: { screenshot }, sleep, onNotMeasured, maxBytes: 100 };
    const whole = new FullHeight(deps, 'a--tall');

    const picture = await whole.prepare();
    const png = await picture.screenshot();

    expect(wrongRows(png)).toEqual([]);
    expect(readPngSize(png).height).toBe(600);
    expect(await picture.seen()).toEqual({ clipped: { reason: 'limit', hidden: 500 } });
    expect(await picture.isSound?.()).toBe(true);
    expect(sha256Hex(await picture.screenshot())).toBe(sha256Hex(png));
    expect(await (await whole.prepare()).seen()).toEqual(await picture.seen());
  });
});

describe('content that comes in late', () => {
  /** A story that has `later` points from the screenshot `shot` on. */
  const growing = (first: number, later: number, shot: number): TallApp => {
    let content = first;
    const app = new TallApp(later, (height) => ({ below: Math.max(0, content - height) }));
    app.color = (row, count) => {
      if (count === shot) content = later;
      return rowColor(row);
    };
    return app;
  };

  it('is in the image of a tall story, which is taken again', async () => {
    const { story } = await captureTall(growing(500, 600, 5));

    expect(story).toMatchObject({ stable: true, attempts: 2, height: 1200 });
  });

  it('is not lost below the fold of a story that fitted before', async () => {
    const { story } = await captureTall(growing(300, 600, 2));

    expect(story).toMatchObject({ stable: true, attempts: 2, height: 1200, clipped: null });
    expect(wrongRows(story.png)).toEqual([]);
  });
});
