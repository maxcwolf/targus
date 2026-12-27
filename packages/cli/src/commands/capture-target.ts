import path from 'node:path';

import { clearCapture } from '../capture/manifest.ts';
import type { CapturePlatformName, ProjectConfig } from '../project-config.ts';
import { captureName } from '../run/capture-dirs.ts';
import { iosCaptureSettings, type IosTarget } from '../run/ios-targets.ts';
import {
  chooseSimulator,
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
  'simulator' | 'app' | 'appearance' | 'appearances' | 'contentSizes' | 'bundleId' | 'target'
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
    options.push({ ...shared, ...iosCaptureSettings(target), simulator, bundleId, out });
  }
  return options;
}

/** `capture` options as Commander parses them, before the target is resolved (ADR 0038). */
export type CaptureFlagValues = Omit<
  CaptureCommandOptions,
  'simulator' | 'app' | 'appearance' | 'target'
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
    if ('kind' in targets) {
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
    const devices = await captureOptions(targets, shared, prepareDeps);
    await clearCapture(flags.out);
    return runners.capture(devices);
  };
}
