import { isSameAvd } from '../adapters/adb-device-list.ts';
import {
  capturePlatforms,
  selectPlatforms,
  type CapturePlatformName,
  type ProjectConfig,
} from '../project-config.ts';
import { namedDevice } from './ios-targets.ts';
import { refuse, type TargetFlags } from './target-flags.ts';

/** The flags that say something of one platform only. */
const platformFlags = {
  ios: { udid: '--udid', simulators: '--simulators' },
  android: {},
  web: {
    storybook: '--storybook',
    viewport: '--viewport',
    pixelRatio: '--pixel-ratio',
    concurrency: '--concurrency',
  },
} as const satisfies Record<CapturePlatformName, FlagNames>;

/** The flags for a device of either native platform. */
const nativeFlags = {
  device: '--device',
  bundleId: '--bundle-id',
  appearance: '--appearance',
} as const;

type FlagNames = Partial<Record<keyof TargetFlags, string>>;

/** Which of `names`, a field and how its flag is written, were passed. */
function passed(flags: TargetFlags, names: FlagNames): string[] {
  return Object.entries(names).flatMap(([field, flag]) =>
    Reflect.get(flags, field) === undefined ? [] : [flag],
  );
}

/** The platform an `--app` is for: an `.apk` is Android's, and anything else iOS's. */
const appPlatform = (app: string): 'ios' | 'android' =>
  app.toLowerCase().endsWith('.apk') ? 'android' : 'ios';

/** The flags that were passed and are for `platform` alone. */
function namedFor(platform: CapturePlatformName, flags: TargetFlags): string[] {
  const isApp = flags.app !== undefined && appPlatform(flags.app) === platform;
  return [...passed(flags, platformFlags[platform]), ...(isApp ? ['--app'] : [])];
}

/** `flags` without an `--app` that is for another platform. */
export function flagsFor(platform: CapturePlatformName, flags: TargetFlags): TargetFlags {
  const { app, ...others } = flags;
  return app === undefined || appPlatform(app) === platform ? flags : others;
}

/** What says which platforms are captured. */
function chosenBy({ platforms, device }: TargetFlags): string {
  if (platforms !== undefined) return '--platform';
  return device === undefined ? 'the targus config' : '--device';
}

const isNative = (platform: CapturePlatformName): boolean => platform !== 'web';

/** The platforms the flags are for, when neither `--platform` nor a config names any. */
function platformsOfFlags(flags: TargetFlags): CapturePlatformName[] {
  const named = capturePlatforms.filter((platform) => namedFor(platform, flags).length > 0);
  const isForDevice = passed(flags, nativeFlags).length > 0;
  // Without an app to tell, a device is an iOS one, as before Android was captured.
  return isForDevice && !named.some(isNative) ? ['ios', ...named] : named;
}

/** The one platform whose device in the config is called `device`; null for none, and for both. */
function platformOfDevice(
  device: string,
  { ios, android }: NonNullable<ProjectConfig['platforms']>,
): CapturePlatformName | null {
  const isIos = namedDevice(device, ios?.devices ?? []) !== undefined;
  const isAndroid = android?.device !== undefined && isSameAvd(android.device, device);
  if (isIos === isAndroid) return null;
  return isIos ? 'ios' : 'android';
}

/**
 * The native platform that `--device` alone runs again: the app's, else the one whose device in the
 * config has that name, else the only one the config has. When that leaves both, it is refused.
 */
function deviceRerun(
  { app, device = '' }: TargetFlags,
  config: ProjectConfig | null,
): CapturePlatformName[] {
  if (app !== undefined) return [appPlatform(app)];
  const named = platformOfDevice(device, config?.platforms ?? {});
  if (named !== null) return [named];
  const configured = selectPlatforms(undefined, config).filter(isNative);
  return configured.length === 0 ? ['ios'] : configured;
}

/** What `--platform`, else `--device`, else the config names. */
function platformsNamed(flags: TargetFlags, config: ProjectConfig | null): CapturePlatformName[] {
  const isRerun = flags.platforms === undefined && flags.device !== undefined;
  return selectPlatforms(isRerun ? deviceRerun(flags, config) : flags.platforms, config);
}

/** Refuse a flag for a platform that is not captured, or for one app or device of the two there are. */
function checkFlags(flags: TargetFlags, platforms: readonly CapturePlatformName[]): void {
  const outside = (flag: string | undefined, platform: string): void => {
    if (flag === undefined) return;
    refuse(
      `${flag} is for ${platform}, and ${chosenBy(flags)} names only ${platforms.join(' and ')}: ` +
        `pass --platform ${platform}, or leave ${flag} out`,
    );
  };
  for (const platform of capturePlatforms) {
    if (!platforms.includes(platform)) outside(namedFor(platform, flags)[0], platform);
  }
  const devices = platforms.filter(isNative);
  if (devices.length === 0) outside(passed(flags, nativeFlags)[0], 'ios');
  if (devices.length < 2) return;
  const choose = 'add --platform ios or --platform android';
  if (flags.device !== undefined) {
    refuse(`--device ${flags.device} could be an iOS simulator or an Android emulator: ${choose}`);
  }
  if (flags.bundleId !== undefined) refuse(`--bundle-id is for one app: ${choose}`);
}

/**
 * The platforms to capture. Without `--platform` or a config that names them, the flags do: a
 * `--storybook` is for the web, and an `--app` for the platform its name ends in. A `--device` is one
 * of the config to run again, so without `--platform` nothing else is captured with it. A flag for a
 * platform that is not captured is an error, since what it asks for would otherwise not happen
 * without a word.
 */
export function platformsOf(
  flags: TargetFlags,
  config: ProjectConfig | null,
): CapturePlatformName[] {
  const isOpen = flags.platforms === undefined && config?.platforms === undefined;
  const byFlags = isOpen ? platformsOfFlags(flags) : [];
  const platforms = byFlags.length > 0 ? byFlags : platformsNamed(flags, config);
  checkFlags(flags, platforms);
  return platforms;
}

/** Refuse the flags that choose what is captured beside a capture, which is published as it is. */
export function refuseSelection(flags: TargetFlags): void {
  if (flags.device !== undefined) {
    refuse('--device names what to capture, and --from-capture is captured already: leave one out');
  }
  const [flag] = passed(flags, { filter: '--filter', limit: '--limit' });
  if (flag === undefined) return;
  refuse(
    `${flag} chooses what is captured, and --from-capture publishes everything that was: pass it ` +
      'to `targus capture`',
  );
}
