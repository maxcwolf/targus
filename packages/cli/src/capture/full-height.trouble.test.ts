import { createFakeStorybookChannel } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { SurfaceError } from './surface-error.ts';
import { plainStory, rowColor, screen, TallApp } from './tall-app.fake.ts';
import { captureTall, wrongRows } from './tall-capture.fake.ts';

/** A story that looks different wherever it is moved to, as if it knew. */
function uneven(content: number): TallApp {
  const app = plainStory(content);
  app.color = (row) => {
    const moved = app.log.findLast((entry) => entry !== 'shot');
    return rowColor(row + (moved?.offset ?? 0));
  };
  return app;
}

describe('a tall image that cannot be trusted', () => {
  it('takes a tile again when it was photographed before the story had moved', async () => {
    const app = plainStory(500);
    const show = app.surface;
    app.surface = (id, request) => {
      if (request.offset === 124 && app.shotCount === 2) app.late = 1;
      return show(id, request);
    };
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ stable: true, attempts: 1 });
    expect(wrongRows(story.png)).toEqual([]);
    expect(app.shotCount).toBe(1 + 2 * 3 + 1);
  });

  it('is unstable, with nothing in it to compare, when two tiles do not agree', async () => {
    const movingRegions = () => [{ x: 0, y: 0, width: 1, height: 1 }];
    const { story } = await captureTall(uneven(500), { movingRegions });

    expect(story).toMatchObject({ stable: false, attempts: 2 });
    expect(story.diff?.movingRegions).toEqual([]);
  });

  it('is the screen in the end when its tiles never agree, and says so', async () => {
    const { story, told } = await captureTall(uneven(500), { maxAttempts: 3 });

    expect(story).toMatchObject({
      height: screen.height,
      stable: true,
      attempts: 3,
      clipped: { reason: 'screen', hidden: 200 },
    });
    expect(story.notMeasured).toContain('do not fit together');
    expect(wrongRows(story.png)).toEqual([]);
    expect(told).toEqual([]);
  });
});

describe('a story that is laid out otherwise by the way to its height', () => {
  it('is measured again at that height, as a SafeAreaView in a scroll view needs', async () => {
    // Coming from above, the safe area adds nothing; it does once the story was a point too low.
    let isInset = true;
    const app = new TallApp(500, (height) => {
      if (height > 500) isInset = false;
      if (height < 500) isInset = true;
      return { lists: [{ content: isInset ? 500 : 480, shown: height, modal: false }] };
    });
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ stable: true, attempts: 1, height: 1000, clipped: null });
  });

  it('is tried again when it needs more than the height found for it', async () => {
    let isLoaded = false;
    const app = new TallApp(500, (height) => ({
      below: Math.max(0, (isLoaded ? 500 : 400) - height),
    }));
    const show = app.surface;
    app.surface = (id, request) => {
      isLoaded ||= request.awaitImages === true;
      return show(id, request);
    };
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ stable: true, attempts: 2, height: 1000, clipped: null });
  });
});

describe('an attempt that goes wrong', () => {
  it('is not trusted when the app no longer answers after it', async () => {
    const app = plainStory(500);
    const silence = new SurfaceError('the app did not answer', 'silence');
    app.fails = () => (app.shotCount >= 7 ? silence : null);
    const { story } = await captureTall(app, { maxAttempts: 1 });

    expect(story.stable).toBe(false);
  });

  it('is retried when a screenshot fails, as for any story', async () => {
    const app = plainStory(500);
    const { screenshot } = app;
    let failed = false;
    app.screenshot = () => {
      if (app.shotCount !== 2 || failed) return screenshot();
      failed = true;
      return Promise.reject(new Error('simctl'));
    };
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ stable: true, attempts: 2, height: 1000 });
  });
});

describe('an app that cannot show any story whole', () => {
  it('has them captured as the screen shows them, and says why', async () => {
    const app = plainStory(800);
    app.fails = () => new SurfaceError('update @targus/react-native');
    const { story, told } = await captureTall(app);

    expect(story).toMatchObject({ height: 600, stable: true, clipped: null });
    expect(story.notMeasured).toBeUndefined();
    expect(told).toEqual(['update @targus/react-native']);
  });

  it('may have a window that is smaller than the screen', async () => {
    const app = plainStory(800);
    app.window = { width: 10, height: 250 };
    const { story, told } = await captureTall(app);

    expect(story).toMatchObject({ height: 600, clipped: { reason: 'screen', hidden: 500 } });
    expect(told).toEqual(['the app does not fill the screen']);
  });

  it('may be on a channel that cannot ask it', async () => {
    const channel = createFakeStorybookChannel([{ id: 'a--tall', title: 'A', name: 'Tall' }]);
    Reflect.deleteProperty(channel, 'surface');
    const { story } = await captureTall(plainStory(800), { channel });

    expect(story.height).toBe(600);
  });

  it('fails the attempt, and blames nobody, when it is gone', async () => {
    const app = plainStory(800);
    app.isGone = true;
    const { story, told } = await captureTall(app);

    expect(story).toMatchObject({ png: null, error: 'the app closed its connection' });
    expect(told).toEqual([]);
  });
});

describe('an app that does not answer', () => {
  const silence = new SurfaceError('the app did not answer', 'silence');

  it('is said of the story when nothing was moved yet, and the screen is kept', async () => {
    const app = plainStory(800);
    app.fails = () => silence;
    const { story, told } = await captureTall(app);

    expect(story).toMatchObject({ height: 600, stable: true, notMeasured: silence.message });
    expect(told).toEqual([]);
  });

  it('is asked to put the story back, and then the picture is of its first screen', async () => {
    const app = plainStory(800);
    app.fails = ({ offset }) => (offset > 200 ? silence : null);
    const { story } = await captureTall(app);

    expect(story).toMatchObject({
      height: 600,
      stable: true,
      attempts: 1,
      clipped: { reason: 'screen', hidden: 500 },
      notMeasured: silence.message,
    });
    expect(story.tall).toBeUndefined();
    expect(wrongRows(story.png)).toEqual([]);
  });

  it('hangs when it does not even put the story back: no picture of its middle is kept', async () => {
    const app = plainStory(800);
    app.hangsPast = 200;
    const { story } = await captureTall(app);

    expect(story).toMatchObject({ png: null, stable: false });
    expect(story.error).toContain('the app stopped responding while it showed a--tall');
  });

  it('is no trouble when the story has thrown: that is what is said', async () => {
    const app = plainStory(800);
    app.fails = () => new SurfaceError('the story is not on screen', 'story');
    const channel = createFakeStorybookChannel([{ id: 'a--tall', title: 'A', name: 'Tall' }]);
    channel.surface = app.surface;
    channel.queueShown('a--tall', { kind: 'error', message: 'late boom' });
    const { story, told } = await captureTall(app, { channel });

    expect(story).toMatchObject({ png: null });
    expect(story.error).toContain('late boom');
    expect(told).toEqual([]);
  });
});
