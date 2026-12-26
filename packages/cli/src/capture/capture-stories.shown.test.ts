import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type StoryIndexEntry,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { AppHungError } from './app-hung-error.ts';
import { captureStories } from './capture-stories.ts';
import { encodeSolidPng } from './solid-png.fake.ts';

// ADR 0057: after each screenshot the app is asked what it shows.

const story: StoryIndexEntry = { id: 'button--primary', title: 'Button', name: 'Primary' };
const other = { kind: 'replaced', by: 'empty--default' } as const;
const own = { kind: 'shown' } as const;
const crash = { kind: 'error', message: 'late boom' } as const;

const first = encodeSolidPng(4, 8, [255, 255, 255, 255]);
const second = encodeSolidPng(4, 8, [0, 0, 0, 255]);
const hash = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

function setup() {
  const clock = createFakeClock();
  const channel = createFakeStorybookChannel([story]);
  const driver = createFakeDeviceDriver();
  driver.queueScreenshots(first);
  const input = {
    channel,
    driver,
    options: { settleMs: 300, stabilityGapMs: 150, renderTimeoutMs: 10000, maxAttempts: 2 },
    clock,
    sleep: (ms: number) => {
      clock.advance(ms);
      return Promise.resolve();
    },
    hash,
    compareImages: () => ({ ratio: 1, diffPixels: 32, sizeChanged: false, diffPng: null }),
  };
  return { channel, driver, input };
}

const withSizes = {
  kind: 'rendered',
  parameters: { delay: null, skip: false, contentSizes: ['ax4', 'ax5'] },
} as const;

describe('captureStories when a story throws after it rendered', () => {
  it('records the error in place of the empty screen, and captures no content size', async () => {
    const { channel, driver, input } = setup();
    channel.setOutcome(story.id, withSizes);
    channel.queueShown(story.id, crash);

    const report = await captureStories(input);

    expect(report.stories).toHaveLength(1);
    expect(report.stories[0]).toMatchObject({ png: null, hash: null, error: 'late boom' });
    expect(driver.calls.map((call) => call.method)).toEqual(['screenshot', 'screenshot']);
  });

  it('records it for a story that never held still too', async () => {
    const { channel, driver, input } = setup();
    driver.queueScreenshots(second, first, second);
    channel.queueShown(story.id, crash);

    const report = await captureStories(input);

    expect(report.stories[0]).toMatchObject({ png: null, error: 'late boom' });
  });

  it('records it for the content size it threw at', async () => {
    const { channel, driver, input } = setup();
    channel.setOutcome(story.id, withSizes);
    channel.queueShown(story.id, own, own, crash);

    const device = { driver, appearance: 'light', launch: () => Promise.resolve() } as const;

    const report = await captureStories({ ...input, device });

    expect(report.stories.map(({ variant, error }) => [variant, error])).toEqual([
      ['default', null],
      ['ax4', null],
      ['ax5', 'late boom'],
    ]);
  });
});

describe('captureStories when the app shows another story', () => {
  it('throws the image away, selects the story again and keeps the new image', async () => {
    const { channel, driver, input } = setup();
    // `first` twice shows the other story, `second` twice this one.
    driver.queueScreenshots(first, second, second);
    channel.queueShown(story.id, other);

    const report = await captureStories(input);

    expect(channel.selected).toEqual([story.id, story.id]);
    expect(report.stories[0]).toMatchObject({ error: null, stable: true, png: second });
  });

  it('selects the story again in the mode it was captured in', async () => {
    const { input } = setup();
    const dark = { name: 'dark', viewport: null, globals: { theme: 'dark' } };
    const channel = createFakeStorybookChannel([story], { supportsModes: true });
    channel.setOutcome(story.id, {
      kind: 'rendered',
      parameters: { delay: null, skip: false, modes: [dark] },
    });
    channel.queueShown(story.id, other);

    await captureStories({ ...input, channel });

    expect(channel.selectedModes).toEqual([null, 'dark', 'dark']);
  });

  it('records an error when it keeps happening', async () => {
    const { channel, input } = setup();
    channel.queueShown(story.id, other, other, other);

    const report = await captureStories(input);

    expect(channel.selected).toHaveLength(3);
    expect(report.stories[0]).toMatchObject({
      png: null,
      error: 'the app keeps showing empty--default in place of this story',
    });
  });

  it('records the error of the second selection', async () => {
    const { channel, input } = setup();
    channel.queueShown(story.id, other);
    const select = channel.selectStory.bind(channel);
    channel.selectStory = (id, timeoutMs) => {
      const selection = select(id, timeoutMs);
      channel.setOutcome(id, { kind: 'error', message: 'broken now' });
      return selection;
    };

    const report = await captureStories(input);

    expect(report.stories[0]).toMatchObject({ png: null, error: 'broken now' });
  });
});

describe('captureStories when the app hangs', () => {
  it('ends the capture instead of failing story after story', async () => {
    const { channel, input } = setup();
    channel.selectStory = () => Promise.reject(new AppHungError('loop--forever'));

    await expect(captureStories(input)).rejects.toThrow(
      'the app stopped responding while it showed loop--forever',
    );
  });
});
