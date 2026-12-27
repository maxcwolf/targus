import path from 'node:path';

import { checkAppBundle } from '../capture/app-bundle.ts';
import { readCaptureManifest, type CaptureManifest } from '../capture/manifest.ts';
import {
  defaultCaptureDeps,
  type CaptureCommandDeps,
  type CaptureCommandOptions,
} from './capture-deps.ts';
import { captureDevices, type DeviceRequest } from './capture-devices.ts';

export type { CaptureCommandDeps, CaptureCommandOptions } from './capture-deps.ts';
export { defaultCaptureDeps } from './capture-deps.ts';

/** How the log calls a device among several. */
const labelOf = ({ target, simulator }: CaptureCommandOptions): string =>
  target ?? ('udid' in simulator ? simulator.udid : simulator.type.name);

/**
 * `targus capture` of the devices of a project, each into its own `out`: boot the simulator, install
 * and launch the app, drive every story over the channel and write `<out>/<storyId>.png` plus
 * `manifest.json`. The simulator is then put back as it was, also after a failure or Ctrl-C. When
 * `choose` leaves out every story, it is not started. A device that fails does not stop the others.
 */
export async function runCaptures(
  devices: readonly CaptureCommandOptions[],
  deps: CaptureCommandDeps = defaultCaptureDeps,
): Promise<void> {
  const { exec, log } = deps;
  const failures: Error[] = [];
  const requests: DeviceRequest[] = [];
  for (const options of devices) {
    const bundleId = await checkAppBundle(options.app, { exec, bundleId: options.bundleId });
    const label = labelOf(options);
    requests.push({
      options: { ...options, bundleId },
      ...(devices.length > 1 ? { label } : {}),
      ended: (error) => {
        if (error !== null) failures.push(error);
        if (error !== null && devices.length > 1) log(`[${label}] failed: ${error.message}`);
        return Promise.resolve();
      },
    });
  }
  await captureDevices(requests, deps);
  const [failure] = failures;
  if (failure !== undefined) throw failure;
}

/** `runCaptures` for one device. */
export async function runCapture(
  options: CaptureCommandOptions,
  deps: CaptureCommandDeps = defaultCaptureDeps,
): Promise<CaptureManifest> {
  await runCaptures([options], deps);
  return readCaptureManifest(path.resolve(options.out));
}
