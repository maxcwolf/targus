import type { Platform } from '@targus/core';

import type { Viewport } from '../adapters/chromium.adapter.ts';
import {
  selectPlatforms,
  type CapturePlatformName,
  type ProjectConfig,
} from '../project-config.ts';
import { androidTarget, type AndroidTarget } from './android-targets.ts';
import { iosTargets, type IosTarget } from './ios-targets.ts';
import { flagsFor, platformsOf, refuseSelection } from './platform-flags.ts';
import { names, optional, refuse, type TargetFlags } from './target-flags.ts';

export type { TargetFlags } from './target-flags.ts';

/** A web capture of a built or running Storybook (ADR 0037). */
export interface WebTarget {
  readonly kind: 'web';
  readonly storybook: string;
  readonly viewport: Viewport;
  readonly pixelRatio: number;
  /** Stories captured at once; the capture picks a number when unset. */
  readonly concurrency?: number;
  readonly deviceName?: string;
  readonly buildTarget?: string;
}

/** What a web capture takes from its target. */
export function webCaptureSettings(target: WebTarget) {
  const { storybook, viewport, pixelRatio, concurrency, buildTarget } = target;
  return {
    ...{ storybook, viewport, pixelRatio },
    ...optional('concurrency', concurrency),
    ...optional('target', buildTarget),
  };
}

/** A capture directory written earlier; its manifest says which platform it is. */
export interface DirTarget {
  readonly kind: 'dir';
  readonly dir: string;
  /** The platform `--platform` asked for, checked against the manifest. */
  readonly platform?: CapturePlatformName;
  readonly deviceName?: string;
  readonly buildTarget?: string;
  /** What the project config calls each platform's capture, where a flag does not. */
  readonly configured?: ProjectConfig['platforms'];
}

export type RunTarget = IosTarget | AndroidTarget | WebTarget | DirTarget;

export const defaultViewport: Viewport = { width: 1200, height: 900 };
export const defaultPixelRatio = 1;

/** The other way to give `targus run` its stories, which `targus capture` does not have. */
const orFromCapture = ', or --from-capture <dir>';

function webTarget(flags: TargetFlags, config: ProjectConfig | null): WebTarget {
  const settings = config?.platforms?.web ?? {};
  const storybook = flags.storybook ?? settings.storybook;
  if (storybook === undefined) {
    return refuse(
      'pass --storybook <dir or url> for web, or set platforms.web.storybook in the targus config',
    );
  }
  return {
    kind: 'web',
    storybook,
    viewport: flags.viewport ?? settings.viewport ?? defaultViewport,
    pixelRatio: flags.pixelRatio ?? settings.pixelRatio ?? defaultPixelRatio,
    ...optional('concurrency', flags.concurrency),
    ...names(flags, settings),
  };
}

function dirTarget(dir: string, flags: TargetFlags, config: ProjectConfig | null): DirTarget {
  refuseSelection(flags);
  if (flags.platforms !== undefined && flags.platforms.length > 1) {
    refuse('--from-capture loads one capture: pass one --platform');
  }
  return {
    kind: 'dir',
    dir,
    ...optional('platform', flags.platforms?.[0]),
    ...names(flags, {}),
    ...optional('configured', config?.platforms),
  };
}

/** `target` under the names a run with this config would publish a capture of `platform`. */
export function withConfiguredNames(target: DirTarget, platform: Platform): DirTarget {
  const { configured, ...given } = target;
  const settings = configured?.[platform] ?? {};
  return {
    ...given,
    ...names(
      { ...optional('deviceName', given.deviceName), ...optional('target', given.buildTarget) },
      settings,
    ),
  };
}

/**
 * What a run captures, one target per device and platform (ADR 0038, ADR 0069): `--from-capture`,
 * else the devices and the Storybook of each platform `selectPlatforms` picks, with flags over the
 * project config over the defaults. Everything a target needs is checked here, before any capture
 * starts.
 */
export function resolveTargets(flags: TargetFlags, config: ProjectConfig | null): RunTarget[] {
  if (flags.fromCapture !== undefined) return [dirTarget(flags.fromCapture, flags, config)];
  const platforms = platformsOf(flags, config);
  if (platforms.length > 1 && flags.deviceName !== undefined) {
    refuse(
      '--device-name names one device: pass one --platform, or set deviceName per platform ' +
        'in the targus config',
    );
  }
  return platforms.flatMap((platform): readonly RunTarget[] => {
    const own = flagsFor(platform, flags);
    const { ios = {}, android = {} } = config?.platforms ?? {};
    if (platform === 'ios') return iosTargets(own, ios, orFromCapture);
    if (platform === 'android') return [androidTarget(own, android, orFromCapture)];
    return [webTarget(own, config)];
  });
}

/** What `targus capture` captures: the devices, or the Storybook, of one platform. */
export function resolveCaptureTargets(
  flags: TargetFlags,
  config: ProjectConfig | null,
): readonly [IosTarget, ...IosTarget[]] | AndroidTarget | WebTarget {
  const platforms = platformsOf(flags, config);
  const [platform] = platforms;
  if (platform === undefined || platforms.length > 1) {
    refuse('`targus capture` captures one platform: pass --platform ios, android or web');
  }
  if (platform === 'web') return webTarget(flags, config);
  const { ios = {}, android = {} } = config?.platforms ?? {};
  return platform === 'android' ? androidTarget(flags, android, '') : iosTargets(flags, ios, '');
}

/** A check a run would report under: its platform, and the target that keeps it apart. */
export interface CheckScope {
  readonly platform: CapturePlatformName;
  readonly target: string;
}

/** The checks a run with these flags and this config sets, for `targus skip` to pass. */
export function resolveChecks(
  flags: Pick<TargetFlags, 'platforms' | 'target'>,
  config: ProjectConfig | null,
): CheckScope[] {
  const settings = config?.platforms ?? {};
  return selectPlatforms(flags.platforms, config).flatMap((platform) => {
    const isDark = platform !== 'web' && settings[platform]?.appearance === 'dark';
    const devices = (platform === 'ios' ? settings.ios?.devices : undefined) ?? [];
    const own = devices.length > 0 ? devices : [{ target: settings[platform]?.target }];
    const targets = flags.target === undefined ? own.map(({ target }) => target) : [flags.target];
    return targets.map((target) => ({ platform, target: target ?? (isDark ? 'dark' : '') }));
  });
}
