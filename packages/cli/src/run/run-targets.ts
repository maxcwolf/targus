import { TargusError, type Appearance, type ContentSize } from '@targus/core';

import type { Viewport } from '../adapters/chromium.adapter.ts';
import {
  selectPlatforms,
  type CapturePlatformName,
  type IosConfig,
  type ProjectConfig,
} from '../project-config.ts';

/** The flags that say what to capture, before the project config fills the gaps (ADR 0038). */
export interface TargetFlags {
  readonly platforms?: readonly CapturePlatformName[];
  readonly fromCapture?: string;
  readonly deviceName?: string;
  readonly target?: string;
  readonly udid?: string;
  readonly app?: string;
  readonly appearance?: Appearance;
  readonly bundleId?: string;
  readonly storybook?: string;
  readonly viewport?: Viewport;
  readonly pixelRatio?: number;
  readonly concurrency?: number;
}

/**
 * An iOS capture on a simulator. In each of these, `buildTarget` is the `target` that keeps the
 * build's baselines and check apart from the platform's other captures (ADR 0056).
 */
export interface IosTarget {
  readonly kind: 'ios';
  readonly udid: string;
  readonly app: string;
  readonly appearance: Appearance;
  /** What every story is also captured in; only the project config can say (ADR 0062). */
  readonly appearances?: readonly Appearance[];
  readonly contentSizes?: readonly ContentSize[];
  readonly bundleId?: string;
  readonly deviceName?: string;
  readonly buildTarget?: string;
}

/** What a simulator capture takes from its target, the bundle id apart. */
export function iosCaptureSettings(target: IosTarget) {
  const { udid, app, appearance, appearances, contentSizes } = target;
  return {
    udid,
    app,
    appearance,
    ...optional('appearances', appearances),
    ...optional('contentSizes', contentSizes),
  };
}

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
export function webCaptureSettings({ storybook, viewport, pixelRatio, concurrency }: WebTarget) {
  return { storybook, viewport, pixelRatio, ...optional('concurrency', concurrency) };
}

/** A capture directory written earlier; its manifest says which platform it is. */
export interface DirTarget {
  readonly kind: 'dir';
  readonly dir: string;
  /** The platform `--platform` asked for, checked against the manifest. */
  readonly platform?: CapturePlatformName;
  readonly deviceName?: string;
  readonly buildTarget?: string;
}

export type RunTarget = IosTarget | WebTarget | DirTarget;

export const defaultViewport: Viewport = { width: 1200, height: 900 };
export const defaultPixelRatio = 1;

/** Copy `value` under `key` only when it is set, for exact optional properties. */
function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

/** What a capture is called: flags over the file. */
function names(flags: TargetFlags, settings: Pick<IosConfig, 'deviceName' | 'target'>) {
  return {
    ...optional('deviceName', flags.deviceName ?? settings.deviceName),
    ...optional('buildTarget', flags.target ?? settings.target),
  };
}

/** The other way to give `targus run` its stories, which `targus capture` does not have. */
const orFromCapture = ', or --from-capture <dir>';

function iosTarget(flags: TargetFlags, config: ProjectConfig | null, instead: string): IosTarget {
  const settings = config?.platforms?.ios ?? {};
  const udid = flags.udid ?? settings.udid;
  const app = flags.app ?? settings.app;
  if (udid === undefined || app === undefined) {
    const missing = [udid === undefined && '--udid', app === undefined && '--app'].filter(Boolean);
    throw new TargusError('bad_request', `pass ${missing.join(' and ')}${instead}`);
  }
  return { kind: 'ios', udid, app, ...iosSettings(flags, settings) };
}

/** The iOS settings that have a default or may be absent: flags over the file. */
function iosSettings(flags: TargetFlags, settings: IosConfig) {
  return {
    appearance: flags.appearance ?? settings.appearance ?? 'light',
    ...optional('appearances', settings.appearances),
    ...optional('contentSizes', settings.contentSizes),
    ...optional('bundleId', flags.bundleId ?? settings.bundleId),
    ...names(flags, settings),
  };
}

function webTarget(flags: TargetFlags, config: ProjectConfig | null): WebTarget {
  const settings = config?.platforms?.web ?? {};
  const storybook = flags.storybook ?? settings.storybook;
  if (storybook === undefined) {
    throw new TargusError(
      'bad_request',
      'pass --storybook <dir or url> for web, or set platforms.web.storybook in the targus ' +
        'config',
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

function dirTarget(dir: string, flags: TargetFlags): DirTarget {
  if (flags.platforms !== undefined && flags.platforms.length > 1) {
    throw new TargusError('bad_request', '--from-capture loads one capture: pass one --platform');
  }
  return {
    kind: 'dir',
    dir,
    ...optional('platform', flags.platforms?.[0]),
    ...optional('deviceName', flags.deviceName),
    ...optional('buildTarget', flags.target),
  };
}

/**
 * What a run captures, one target per platform (ADR 0038): `--from-capture`, else each platform
 * `selectPlatforms` picks, with flags over the project config over the defaults. Everything a
 * target needs is checked here, before any capture starts.
 */
export function resolveTargets(flags: TargetFlags, config: ProjectConfig | null): RunTarget[] {
  if (flags.fromCapture !== undefined) return [dirTarget(flags.fromCapture, flags)];
  const platforms = selectPlatforms(flags.platforms, config);
  if (platforms.length > 1 && flags.deviceName !== undefined) {
    throw new TargusError(
      'bad_request',
      '--device-name names one device: pass one --platform, or set deviceName per platform ' +
        'in the targus config',
    );
  }
  return platforms.map((platform) =>
    platform === 'ios' ? iosTarget(flags, config, orFromCapture) : webTarget(flags, config),
  );
}

/** The one target `targus capture` takes; a config naming two platforms needs `--platform`. */
export function resolveCaptureTarget(
  flags: TargetFlags,
  config: ProjectConfig | null,
): IosTarget | WebTarget {
  const platforms = selectPlatforms(flags.platforms, config);
  const [platform] = platforms;
  if (platform === undefined || platforms.length > 1) {
    throw new TargusError(
      'bad_request',
      '`targus capture` captures one platform: pass --platform ios or --platform web',
    );
  }
  return platform === 'ios' ? iosTarget(flags, config, '') : webTarget(flags, config);
}

/** A `--from-capture` directory must hold the platform `--platform` asked for. */
export function checkCapturePlatform(target: RunTarget, dir: string, platform: string): void {
  if (target.kind !== 'dir' || target.platform === undefined || target.platform === platform) {
    return;
  }
  throw new TargusError(
    'bad_request',
    `${dir} holds a ${platform} capture, not ${target.platform}: check --platform`,
  );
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
  return selectPlatforms(flags.platforms, config).map((platform) => {
    const own = settings[platform]?.target;
    const isDark = platform === 'ios' && settings.ios?.appearance === 'dark';
    return { platform, target: flags.target ?? own ?? (isDark ? 'dark' : '') };
  });
}
