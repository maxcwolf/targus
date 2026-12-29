import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type FakeStorybookChannel,
  type StoryCaptureParameters,
  type StoryIndexEntry,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { AppHungError } from './app-hung-error.ts';
import { fakeCaptureDevice } from './capture-device.fake.ts';
import { captureStories } from './capture-stories.ts';
import { NeverInFrontError } from './never-in-front-error.ts';
import { encodeSolidPng } from './solid-png.fake.ts';

// A story that ends the app, or leaves something behind for a later one (ADR 0065).

const story = (name: string): StoryIndexEntry => ({ id: `x--${name}`, title: 'X', name });
const index = ['a', 'b', 'c', 'd'].map(story);
const white = encodeSolidPng(4, 8, [255, 255, 255, 255]);
const alert = encodeSolidPng(4, 8, [0, 0, 0, 255]);
const crash = { kind: 'disconnect' } as const;
const fine = { kind: 'rendered' } as const;

function setup(options?: Parameters<typeof createFakeStorybookChannel>[1]) {
  const clock = createFakeClock();
  const channel = createFakeStorybookChannel(index, options);
  const driver = createFakeDeviceDriver();
  const lines: string[] = [];
  driver.queueScreenshots(white);
  const input = {
    channel,
    driver,
    device: fakeCaptureDevice(driver, channel, lines),
    options: { settleMs: 300, stabilityGapMs: 150, renderTimeoutMs: 10000, maxAttempts: 2 },
    clock,
    sleep: (ms: number) => {
      clock.advance(ms);
      return Promise.resolve();
    },
    hash: (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64'),
    compareImages: () => ({ ratio: 1, diffPixels: 32, sizeChanged: false, diffPng: null }),
  };
  const launches = () => driver.calls.filter(({ method }) => method === 'launch').length;
  return { channel, driver, input, lines, launches };
}

/** Run `first` with the next selection of a story, in place of what it usually does. */
function onNextSelection(channel: FakeStorybookChannel, id: string, first: () => void): void {
  const select = channel.selectStory.bind(channel);
  let isDone = false;
  channel.selectStory = (storyId, ...rest) => {
    if (storyId === id && !isDone) {
      isDone = true;
      first();
    }
    return select(storyId, ...rest);
  };
}

describe('captureStories when a story ends the app', () => {
  it('records it as an error, starts the app again and goes on', async () => {
    const { channel, input, launches } = setup();
    channel.setOutcome('x--b', crash);

    const { stories } = await captureStories(input);

    expect(stories.map(({ id, variant, png }) => [id, variant, png !== null])).toEqual([
      ['x--a', 'default', true],
      ['x--b', 'default', false],
      ['x--c', 'default', true],
      ['x--d', 'default', true],
    ]);
    expect(stories[1]?.error).toBe(
      'the app co.example closed its Storybook channel connection while it showed x--b',
    );
    expect(channel.selected).toEqual(['x--a', 'x--b', 'x--b', 'x--c', 'x--d']);
    expect(launches()).toBe(2);
  });

  it('does not blame a story that does not do it again in a new app', async () => {
    const { channel, driver, input, lines } = setup();
    channel.setOutcome('x--b', crash);
    const launch = driver.launch.bind(driver);
    driver.launch = (...args) => {
      channel.setOutcome('x--b', fine);
      return launch(...args);
    };

    const { stories } = await captureStories(input);

    expect(stories.map(({ error }) => error)).toEqual([null, null, null, null]);
    expect(lines).toEqual([
      expect.stringMatching(/while it showed x--b\. The story is captured once more/),
      'starting the app again',
    ]);
  });
});

describe('captureStories when a story hangs the app, or ends it in another setting', () => {
  it('records a story that stops the JavaScript of the app, too', async () => {
    const { channel, input } = setup();
    const select = channel.selectStory.bind(channel);
    channel.selectStory = (id, ...rest) =>
      id === 'x--c' ? Promise.reject(new AppHungError(id)) : select(id, ...rest);

    const { stories } = await captureStories(input);

    expect(stories.map(({ id, error }) => [id, error !== null])).toEqual([
      ['x--a', false],
      ['x--b', false],
      ['x--c', true],
      ['x--d', false],
    ]);
    expect(stories[2]?.error).toContain('the app stopped responding while it showed x--c');
  });

  it('ends the run when the app is not in front, since no picture would show a story', async () => {
    const { channel, input } = setup();
    channel.selectStory = () => Promise.reject(new NeverInFrontError(8000));

    await expect(captureStories(input)).rejects.toThrow('did not come to the front within 8s');
  });

  it('puts the device back before the next story when it ends in another setting', async () => {
    const { channel, driver, input } = setup();
    const parameters: StoryCaptureParameters = { delay: null, skip: false, contentSizes: ['ax5'] };
    channel.setOutcome('x--a', { kind: 'rendered', parameters });
    const setContentSize = driver.setContentSize.bind(driver);
    driver.setContentSize = async (size) => {
      await setContentSize(size);
      if (size === 'ax5') channel.disconnect();
    };

    const { stories } = await captureStories(input);

    expect(stories.map(({ id, error }) => [id, error !== null])).toEqual([
      ['x--a', true],
      ['x--b', false],
      ['x--c', false],
      ['x--d', false],
    ]);
    const relevant = driver.calls.flatMap((call) => {
      if (call.method === 'launch') return ['launch'];
      return call.method === 'setContentSize' ? [call.contentSize] : [];
    });
    expect(relevant).toEqual(['ax5', 'l', 'launch', 'ax5', 'l', 'launch']);
  });
});

describe('captureStories when it is not the stories that end the app', () => {
  it('stops at the third in a row, naming them', async () => {
    const { channel, input } = setup();
    for (const { id } of index) channel.setOutcome(id, crash);

    await expect(captureStories(input)).rejects.toThrow(
      'while it showed x--c. It was the last of 3 stories in a row to do so (x--a, x--b, x--c); ' +
        'the partial capture was discarded',
    );
  });

  it('counts anew after a story that works', async () => {
    const { channel, input } = setup();
    for (const id of ['x--a', 'x--b', 'x--d']) channel.setOutcome(id, crash);

    const { stories } = await captureStories(input);

    expect(stories.filter(({ error }) => error !== null)).toHaveLength(3);
  });

  it('stops when the app does not start again', async () => {
    const { channel, driver, input } = setup();
    channel.setOutcome('x--b', crash);
    channel.relaunch = async (launch) => {
      await launch();
      driver.exitApp();
      return new Promise(() => undefined);
    };

    await expect(captureStories(input)).rejects.toThrow(
      'the app co.example exited as it was started again, probably a crash',
    );
  });

  it('starts nothing again once the capture is stopped', async () => {
    const { channel, input, launches } = setup();
    const stop = new AbortController();
    channel.setOutcome('x--b', crash);
    onNextSelection(channel, 'x--b', () => {
      stop.abort(new Error('stopped by SIGINT'));
    });

    await expect(captureStories({ ...input, signal: stop.signal })).rejects.toThrow('SIGINT');
    expect(launches()).toBe(0);
  });
});

describe('captureStories when a native dialog opens', () => {
  it('captures a story again without the dialog that an earlier one opened late', async () => {
    const { channel, driver, input, launches } = setup();
    let isLate = false;
    Object.defineProperty(channel, 'dialogOpened', { get: () => isLate });
    onNextSelection(channel, 'x--b', () => {
      isLate = true;
    });
    const launch = driver.launch.bind(driver);
    driver.launch = (...args) => {
      isLate = false;
      return launch(...args);
    };
    driver.screenshot = () => Promise.resolve(isLate ? alert : white);

    const { stories } = await captureStories(input);

    expect(stories.map(({ png }) => png)).toEqual([white, white, white, white]);
    expect(channel.selected).toEqual(['x--a', 'x--b', 'x--b', 'x--c', 'x--d']);
    expect(launches()).toBe(1);
  });

  it('keeps the dialog of a story that opens it again, and asks a second one in a row once', async () => {
    const { channel, input, launches } = setup();
    channel.setOpensDialog('x--b');
    channel.setOpensDialog('x--c');

    const { stories } = await captureStories(input);

    expect(stories).toHaveLength(4);
    expect(channel.selected).toEqual(['x--a', 'x--b', 'x--b', 'x--c', 'x--d']);
    expect(launches()).toBe(3);
  });

  it('does not select a story again only to read its modes', async () => {
    const { channel, input } = setup({ supportsModes: true });
    const modes = [{ name: 'brand', globals: {}, viewport: null }];
    channel.setOutcome('x--a', { kind: 'rendered', parameters: { ...none, modes } });
    channel.setOpensDialog('x--a');

    await captureStories({ ...input, stories: index.slice(0, 1) });

    expect(channel.selectedModes).toEqual([null, 'brand']);
  });
});

const none: StoryCaptureParameters = { delay: null, skip: false };

describe('captureStories when a story fails in one setting', () => {
  it('gives it a new start in the next one', async () => {
    const { channel, input } = setup();
    channel.setOutcome('x--a', {
      kind: 'rendered',
      parameters: { ...none, appearances: ['dark'], contentSizes: ['ax5'] },
    });
    const tooLarge = { kind: 'error', message: 'too large' } as const;
    // Asked after the default shots; after ax5 is set; after dark is set, where it still stands.
    channel.queueShown('x--a', { kind: 'shown' }, tooLarge, tooLarge);
    let selections = 0;
    const select = channel.selectStory.bind(channel);
    channel.selectStory = (...args) => {
      selections += 1;
      return selections === 2 ? Promise.resolve(tooLarge) : select(...args);
    };

    const { stories } = await captureStories({ ...input, stories: index.slice(0, 1) });

    expect(stories.map(({ variant, error }) => [variant, error])).toEqual([
      ['default', null],
      ['ax5', 'too large'],
      ['dark', null],
      ['dark-ax5', null],
    ]);
  });

  it('says so when the app never got to draw it', async () => {
    const { channel, input } = setup();
    channel.setOutcome('x--a', {
      kind: 'rendered',
      parameters: { ...none, appearances: ['dark'] },
    });
    channel.followSettings = async (change, { appearance }) => {
      await change();
      return appearance === 'light' ? 'drawn' : 'late';
    };

    const { stories } = await captureStories({ ...input, stories: index.slice(0, 1) });

    expect(stories.map(({ variant, error }) => [variant, error])).toEqual([
      ['default', null],
      [
        'dark',
        'timeout after 10000ms: the app is still drawing the story in dark mode at text size l',
      ],
    ]);
  });
});

describe('captureStories when a story keeps the app in one appearance', () => {
  it('fails an appearance the app does not go into with this story, and no other', async () => {
    const { channel, input } = setup();
    channel.setOutcome('x--a', {
      kind: 'rendered',
      parameters: { ...none, appearances: ['dark'] },
    });
    channel.followSettings = async (change, { appearance }) => {
      await change();
      return appearance === 'light' ? 'drawn' : 'kept';
    };

    const { stories } = await captureStories({ ...input, stories: index.slice(0, 2) });

    expect(stories.map(({ id, variant, error }) => [id, variant, error])).toEqual([
      ['x--a', 'default', null],
      ['x--a', 'dark', expect.stringContaining('does not go into dark mode while this story')],
      ['x--b', 'default', null],
    ]);
  });
});
