import type { FakeDeviceDriver, FakeStorybookChannel } from '@targus/core';

import type { CaptureDevice } from './capture-story.ts';
import { DeviceApp } from './device-app.ts';

/** Test-only: a device in light mode whose app speaks over `channel`; `lines` gets what it logs. */
export function fakeCaptureDevice(
  driver: FakeDeviceDriver,
  channel: FakeStorybookChannel,
  lines: string[] = [],
): CaptureDevice {
  const log = (line: string): void => {
    lines.push(line);
  };
  const app = new DeviceApp({ driver, channel, bundleId: 'co.example', pollMs: 5, log });
  return { driver, app, appearance: 'light' };
}
