import path from 'node:path';

import { clearCapture } from '../capture/manifest.ts';
import type { CapturePlatformName, ProjectConfig } from '../project-config.ts';
import type { AndroidTarget } from '../run/android-targets.ts';
import { captureName, forgetCaptures } from '../run/capture-dirs.ts';
import { nativeCaptureSettings, type IosTarget } from '../run/ios-targets.ts';
import {
  chooseSimulator,
  isAndroid,
  isDevice,
  prepareTargets,
  type PrepareDeps,
} from '../run/prepare-target.ts';
import { resolveCaptureTargets, webCaptureSettings } from '../run/run-targets.ts';
import type { TargetFlags } from '../run/target-flags.ts';
import type { CaptureCommandOptions } from './capture.ts';
import type { WebCaptureOptions } from './capture-web.ts';

/** What `targus capture` is told for all of its devices. */
type SharedOptions = Omit<
  CaptureCommandOptions,
  | 'platform'
  | 'simulator'
  | 'app'
  | 'appearance'
  | 'appearances'
  | 'contentSizes'
  | 'bundleId'
  | 'target'
  | 'notes'
>;

/**
 * What `targus capture` captures each device with; several get a directory each in `out`, as in
 * `targus run`. It works offline, so without a `runtime` in the config a simulator of targus's own
 * has the newest iOS version: there is no baseline to ask for.
 */
async function captureOptions(
  targets: readonly IosTarget[],
  shared: SharedOptions,
  deps: PrepareDeps,
): Promise<CaptureCommandOptions[]> {
  const devices = (await prepareTargets(targets, deps)).filter(isDevice);
  const options: CaptureCommandOptions[] = [];
  for (const device of devices) {
    const { target, bundleId } = device;
    const { simulator, warning } = await chooseSimulator(device, () => Promise.resolve(null));
    if (warning !== null) process.stdout.write(`warning: ${warning}\n`);
    const out = devices.length > 1 ? path.join(shared.out, captureName(target)) : shared.out;
    options.push({ ...shared, ...nativeCaptureSettings(target), simulator, bundleId, out });
  }
  return options;
}

/** What `targus capture` captures an Android emulator with. */
async function androidOptions(
  target: AndroidTarget,
  shared: SharedOptions,
  deps: PrepareDeps,
): Promise<CaptureCommandOptions[]> {
  const prepared = (await prepareTargets([target], deps)).filter(isAndroid);
  return prepared.map(({ serial, bundleId, notes }) => ({
    ...{ ...shared, ...nativeCaptureSettings(target), platform: 'android', bundleId, notes },
    simulator: { udid: serial },
  }));
}

/** `capture` options as Commander parses them, before the target is resolved (ADR 0038). */
export type CaptureFlagValues = Omit<
  CaptureCommandOptions,
  'platform' | 'simulator' | 'app' | 'appearance' | 'target' | 'notes'
> &
  Omit<TargetFlags, 'platforms' | 'fromCapture' | 'deviceName' | 'target'> & {
    readonly platform?: readonly CapturePlatformName[];
    readonly config?: string;
  };

export type LoadProject = (file: string | undefined) => Promise<ProjectConfig | null>;

interface CaptureRunners {
  readonly capture: (devices: readonly CaptureCommandOptions[]) => Promise<unknown>;
  readonly captureWeb: (options: WebCaptureOptions) => Promise<unknown>;
}

/** `targus capture`: pick the devices or the browser it runs, for that platform's runner. */
export function captureAction(
  load: LoadProject,
  runners: CaptureRunners,
  prepareDeps: PrepareDeps,
) {
  return async (flags: CaptureFlagValues): Promise<unknown> => {
    const { platform, config, ...rest } = flags;
    const targets = resolveCaptureTargets(
      { ...rest, ...(platform === undefined ? {} : { platforms: platform }) },
      await load(config),
    );
    const tuning = {
      out: flags.out,
      settle: flags.settle,
      stabilityGap: flags.stabilityGap,
      renderTimeout: flags.renderTimeout,
      attempts: flags.attempts,
      ...(flags.filter === undefined ? {} : { filter: flags.filter }),
      ...(flags.limit === undefined ? {} : { limit: flags.limit }),
    };
    if ('kind' in targets && targets.kind === 'web') {
      await clearCapture(flags.out);
      return runners.captureWeb({ ...tuning, ...webCaptureSettings(targets) });
    }
    const shared = {
      ...tuning,
      port: flags.port,
      ...(flags.host === undefined ? {} : { host: flags.host }),
      ...(flags.simulators === undefined ? {} : { simulators: flags.simulators }),
      connectTimeout: flags.connectTimeout,
    };
    const devices =
      'kind' in targets
        ? await androidOptions(targets, shared, prepareDeps)
        : await captureOptions(targets, shared, prepareDeps);
    await (devices.length > 1 ? forgetCaptures(flags.out, ['ios']) : clearCapture(flags.out));
    return runners.capture(devices);
  };
}
