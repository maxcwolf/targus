import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  homeIndicatorRegions,
} from '@targus/core';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { FakeBrowser } from '../adapters/browser-page.fake.ts';
import { writeFakeApp } from '../capture/app-bundle.fake.ts';
import { encodeRgbaPng, type Rgba } from '../capture/solid-png.fake.ts';
import { portOf } from './capture.fake.ts';
import { captureWebStories } from './capture-web-stories.ts';
import { defaultCaptureDeps, runCapture } from './capture.ts';

// What a capture leaves out of its diff (ADR 0055), from the commands down to the story's record.
const story = { id: 'a--one', title: 'A', name: 'One' };
const clock = createFakeClock();
const sleep = (): Promise<void> => Promise.resolve();

/** A white image with one box in a shade of grey. */
const withBox = (
  [width, height]: readonly [number, number],
  [left, top, boxWidth, boxHeight]: readonly [number, number, number, number],
  shade: number,
): Uint8Array =>
  encodeRgbaPng(width, height, (x, y): Rgba => {
    const inside = x >= left && x < left + boxWidth && y >= top && y < top + boxHeight;
    return inside ? [shade, shade, shade, 255] : [255, 255, 255, 255];
  });

let out: string;

beforeEach(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'targus-capture-diff-'));
});

afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

/** Capture the story on a device that takes `shots`, and give its record in the manifest. */
async function captureOnDevice(shots: readonly Uint8Array[]) {
  const app = await writeFakeApp(path.join(out, 'Example.app'));
  const driver = createFakeDeviceDriver();
  driver.queueScreenshots(...shots);
  const manifest = await runCapture(
    {
      ...{ simulator: { udid: 'SIM' }, app, bundleId: 'co.example.app', out, port: 7007 },
      ...{ appearance: 'light', settle: 0, stabilityGap: 0, attempts: 1 },
      ...{ renderTimeout: 1000, connectTimeout: 1000 },
    },
    {
      ...defaultCaptureDeps,
      clock,
      sleep,
      log: () => undefined,
      openPort: () => Promise.resolve(portOf(createFakeStorybookChannel([story]))),
      createDriver: () => driver,
    },
  );
  return { record: manifest.stories[0], blank: manifest.summary.blank };
}

it('leaves the home indicator of an iOS screen out, and calls a screen with only that blank', async () => {
  // The shape of a phone at a quarter of its size.
  const bar = [98, 624, 107, 10] as const;
  const { record, blank } = await captureOnDevice([100, 0].map((k) => withBox([300, 650], bar, k)));

  expect(record).toMatchObject({ stable: true, diff: { movingRegions: [] } });
  expect(record?.diff?.ignoredRegions).toEqual(homeIndicatorRegions({ width: 300, height: 650 }));
  expect(blank).toEqual(['a--one']);
});

it('says where an unstable story moved on iOS', async () => {
  const { record } = await captureOnDevice(
    [100, 0].map((shade) => withBox([300, 650], [100, 100, 8, 8], shade)),
  );

  expect(record).toMatchObject({
    stable: false,
    diff: { movingRegions: [{ x: 80, y: 80, width: 48, height: 48 }] },
  });
});

it('says where an unstable story moved on the web', async () => {
  const browser = new FakeBrowser({ 'a--one': { event: 'storyRendered' } });
  let shade = 0;
  const report = await captureWebStories({
    session: {
      openPage: async (size) => {
        const page = await browser.openPage(size);
        page.screenshot = () => Promise.resolve(withBox([128, 128], [48, 48, 8, 8], (shade += 50)));
        return page;
      },
      gone: browser.gone,
      browser: 'chromium',
      close: () => Promise.resolve(),
    },
    baseUrl: 'http://127.0.0.1:6006',
    options: {
      ...{ viewport: { width: 1200, height: 900 }, pixelRatio: 1, concurrency: 1 },
      ...{ settle: 0, stabilityGap: 0, renderTimeout: 1000, attempts: 1 },
    },
    clock,
    sleep,
    log: () => undefined,
    fetch: () =>
      Promise.resolve(Response.json({ v: 5, entries: { 'a--one': { ...story, type: 'story' } } })),
  });

  expect(report.stories).toMatchObject([
    { stable: false, diff: { movingRegions: [{ x: 32, y: 32, width: 48, height: 48 }] } },
  ]);
});
