import path from 'node:path';

import { TargusError } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import { readCaptureManifest } from '../capture/manifest.ts';
import type { RunTarget } from './run-targets.ts';

/** What `prepareTarget` asks the machine. */
export interface PrepareDeps {
  readonly exec: Exec;
  readonly simulatorName: (udid: string, exec: Exec) => Promise<string | null>;
  /** Checks `--app` before the simulator boots and answers its bundle id (`checkAppBundle`). */
  readonly checkApp: (app: string, bundleId: string | undefined, exec: Exec) => Promise<string>;
  /** Checks that a `--storybook` directory holds a Storybook (`checkStorybook`). */
  readonly checkStorybook: (storybook: string) => Promise<void>;
}

/** A target with what was checked before any capture: the device name and the bundle id. */
export interface PreparedTarget {
  readonly target: RunTarget;
  /** Null when the capture itself names the device, as a browser's does. */
  readonly device: string | null;
  readonly bundleId?: string;
}

export const noDeviceName = 'cannot tell the device name: pass --device-name';

async function simulatorDevice(udid: string, deps: PrepareDeps): Promise<string> {
  const name = await deps.simulatorName(udid, deps.exec);
  if (name === null) {
    throw new TargusError(
      'bad_request',
      `no simulator with UDID ${udid} in \`xcrun simctl list devices\`: check --udid, ` +
        'or pass --device-name',
    );
  }
  return name;
}

/** The device a capture directory names; one an older CLI captured on a simulator does not. */
async function capturedDevice(dir: string): Promise<string> {
  const { device } = (await readCaptureManifest(path.resolve(dir))).summary;
  if (device.name === null) throw new TargusError('bad_request', noDeviceName);
  return device.name;
}

/** Everything about a target that can be checked in a second, before anything slow. */
export async function prepareTarget(target: RunTarget, deps: PrepareDeps): Promise<PreparedTarget> {
  if (target.kind === 'dir') {
    return { target, device: target.deviceName ?? (await capturedDevice(target.dir)) };
  }
  if (target.kind === 'web') {
    await deps.checkStorybook(target.storybook);
    return { target, device: target.deviceName ?? null };
  }
  const device = target.deviceName ?? (await simulatorDevice(target.udid, deps));
  const bundleId = await deps.checkApp(target.app, target.bundleId, deps.exec);
  return { target, device, bundleId };
}
