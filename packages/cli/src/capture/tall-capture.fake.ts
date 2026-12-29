import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  decodePng,
  type StoryCaptureParameters,
} from '@targus/core';

import { fakeCaptureDevice } from './capture-device.fake.ts';
import { captureStories, type CaptureStoriesInput } from './capture-stories.ts';
import { compareWithCore } from './compare-images.ts';
import { sha256Hex } from './png.ts';
import { rowColor, screen, type TallApp } from './tall-app.fake.ts';

export interface TallCapture extends Partial<Omit<CaptureStoriesInput, 'options'>> {
  readonly parameters?: Partial<StoryCaptureParameters>;
  readonly maxAttempts?: number;
}

/** Test-only: capture the one story of `app` on a device, with everything that was said of it. */
export async function captureTall(app: TallApp, overrides: TallCapture = {}) {
  const { parameters, maxAttempts = 2, ...input } = overrides;
  const channel = createFakeStorybookChannel([{ id: 'a--tall', title: 'A', name: 'Tall' }]);
  channel.setOutcome('a--tall', {
    kind: 'rendered',
    parameters: { delay: null, skip: false, ...parameters },
  });
  channel.surface = app.surface;
  const driver = createFakeDeviceDriver();
  driver.screenshot = app.screenshot;
  driver.launch = () => {
    app.start();
    return Promise.resolve();
  };
  const told: string[] = [];
  const report = await captureStories({
    channel,
    driver,
    device: fakeCaptureDevice(driver, channel),
    options: { settleMs: 300, stabilityGapMs: 150, renderTimeoutMs: 10_000, maxAttempts },
    clock: createFakeClock(),
    sleep: () => Promise.resolve(),
    hash: sha256Hex,
    compareImages: compareWithCore,
    onNotMeasured: (reason) => told.push(reason),
    ...input,
  });
  const [story] = report.stories;
  if (story === undefined) throw new Error('no story');
  return { report, story, told };
}

/** The rows of a PNG between the status bar and the home indicator that are not the story's. */
export function wrongRows(png: Uint8Array | null): number[] {
  if (png === null) throw new Error('no image');
  const image = decodePng(png);
  return Array.from({ length: image.height - 60 }, (_, index) => index + 40).filter((row) => {
    const pixel = image.data.subarray(row * screen.width * 4, row * screen.width * 4 + 4);
    return rowColor(row).some((value, at) => value !== pixel[at]);
  });
}
