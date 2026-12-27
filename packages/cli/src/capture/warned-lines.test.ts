import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type StoryIndexEntry,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { fakeCaptureDevice } from './capture-device.fake.ts';
import { captureStories } from './capture-stories.ts';
import { buildManifest, CaptureManifest } from './manifest.ts';
import { missingImagesLines, ownAppearanceLines } from './warned-lines.ts';
import { encodeSolidPng } from './solid-png.fake.ts';

interface Stories {
  /** How many images a story lacks. */
  readonly missing?: Readonly<Record<string, number>>;
  /** The appearance a story sets, whatever the device is set to. */
  readonly own?: Readonly<Record<string, string>>;
  readonly appearances?: readonly ('light' | 'dark')[];
}

/** Capture `count` stories, at a large text size too, and read the manifest back. */
async function capture(count: number, { missing = {}, own = {}, appearances }: Stories) {
  const index = Array.from({ length: count }, (_, at): StoryIndexEntry => {
    return { id: `a--${at}`, title: 'A', name: String(at) };
  });
  const clock = createFakeClock();
  const channel = createFakeStorybookChannel(index);
  let onScreen = '';
  channel.selectStory = (id) => {
    onScreen = id;
    return Promise.resolve({ kind: 'rendered' });
  };
  channel.missingImages = (id) => missing[id] ?? 0;
  channel.ownAppearance = () => own[onScreen] ?? null;
  const driver = createFakeDeviceDriver();
  driver.queueScreenshots(encodeSolidPng(4, 8, [255, 255, 255, 255]));
  const report = await captureStories({
    channel,
    driver,
    device: { ...fakeCaptureDevice(driver, channel), contentSizes: ['ax5'], appearances },
    options: { settleMs: 1, stabilityGapMs: 1, renderTimeoutMs: 100, maxAttempts: 1 },
    clock,
    sleep: () => Promise.resolve(),
    hash: () => 'same',
    compareImages: () => ({ ratio: 0, diffPixels: 0, sizeChanged: false, diffPng: null }),
  });
  const run = {
    platform: 'ios',
    udid: 'SIM',
    appearance: 'light',
    bundleId: 'co.example',
  } as const;
  const more = { appPath: null, settleMs: 1, stabilityGapMs: 1 };
  return CaptureManifest.parse(buildManifest(report, { ...run, ...more }));
}

describe('missingImagesLines', () => {
  it('names the stories that were captured without an image, and fails none', async () => {
    const manifest = await capture(2, { missing: { 'a--1': 3 } });

    expect(missingImagesLines(manifest)).toEqual([
      'warning: 2 snapshots were captured without all remote images, which failed to load or took ' +
        'longer than 5 seconds: a--1, a--1@ax5',
    ]);
    expect(manifest.summary.failed).toBe(0);
    expect(manifest.stories.map(({ missingImages }) => missingImages)).toEqual([
      ...[undefined, undefined, 3, 3],
    ]);
  });

  it('says nothing when all are there', async () => {
    expect(missingImagesLines(await capture(1, {}))).toEqual([]);
  });

  it('names ten at most', async () => {
    const missing = Object.fromEntries(Array.from({ length: 6 }, (_, at) => [`a--${at}`, 1]));

    const [line] = missingImagesLines(await capture(6, { missing }));

    expect(line).toMatch(/a--4@ax5 and 2 more, under `missingImages` in the manifest$/);
  });
});

describe('ownAppearanceLines', () => {
  it('names the dark snapshots of a story that sets light mode, and no others', async () => {
    const own = { 'a--0': 'dark', 'a--1': 'light' };
    const manifest = await capture(3, { own, appearances: ['light', 'dark'] });

    expect(ownAppearanceLines(manifest)).toEqual([
      'warning: 2 snapshots were captured in light mode in place of dark, because the story or a ' +
        'decorator sets it with Appearance.setColorScheme: a--1@dark, a--1@dark-ax5',
    ]);
    expect(manifest.summary.failed).toBe(0);
  });

  it('says nothing of a story that is captured in one appearance', async () => {
    expect(ownAppearanceLines(await capture(1, { own: { 'a--0': 'dark' } }))).toEqual([]);
  });
});
