import path from 'node:path';

import { TargusError } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import { readCaptureManifest } from '../capture/manifest.ts';
import { withConfiguredNames, type DirTarget, type RunTarget } from './run-targets.ts';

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
      `no simulator with UDID ${udid}: \`xcrun simctl list devices available\` shows the UDID of ` +
        'each one',
    );
  }
  return name;
}

/**
 * A capture directory, published as the run that captured it would: under the config's names for its
 * platform. One an older CLI captured on a simulator does not name the device.
 */
async function prepareDir(dir: DirTarget): Promise<PreparedTarget> {
  const { platform, device } = (await readCaptureManifest(path.resolve(dir.dir))).summary;
  const target = withConfiguredNames(dir, platform);
  const name = target.deviceName ?? device.name;
  if (name === null) throw new TargusError('bad_request', noDeviceName);
  return { target, device: name };
}

/** Everything about a target that can be checked in a second, before anything slow. */
export async function prepareTarget(target: RunTarget, deps: PrepareDeps): Promise<PreparedTarget> {
  if (target.kind === 'dir') return prepareDir(target);
  if (target.kind === 'web') {
    await deps.checkStorybook(target.storybook);
    return { target, device: target.deviceName ?? null };
  }
  // Also when a flag names the device: a simulator that is not there is best heard of now.
  const simulator = await simulatorDevice(target.udid, deps);
  const device = target.deviceName ?? simulator;
  const bundleId = await deps.checkApp(target.app, target.bundleId, deps.exec);
  return { target, device, bundleId };
}
