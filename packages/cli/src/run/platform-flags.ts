import {
  capturePlatforms,
  selectPlatforms,
  type CapturePlatformName,
  type ProjectConfig,
} from '../project-config.ts';
import { refuse, type TargetFlags } from './target-flags.ts';

/** The flags that say something of one platform only. */
const platformFlags = {
  ios: {
    device: '--device',
    udid: '--udid',
    simulators: '--simulators',
    app: '--app',
    bundleId: '--bundle-id',
    appearance: '--appearance',
  },
  web: {
    storybook: '--storybook',
    viewport: '--viewport',
    pixelRatio: '--pixel-ratio',
    concurrency: '--concurrency',
  },
} as const satisfies Record<CapturePlatformName, Partial<Record<keyof TargetFlags, string>>>;

/** Which of `names`, a field and how its flag is written, were passed. */
function passed<T extends object>(flags: T, names: Partial<Record<keyof T, string>>): string[] {
  return Object.entries(names).flatMap(([field, flag]) =>
    Reflect.get(flags, field) === undefined ? [] : [flag as string],
  );
}

/** What says which platforms are captured. */
function chosenBy({ platforms, device }: TargetFlags): string {
  if (platforms !== undefined) return '--platform';
  return device === undefined ? 'the targus config' : '--device';
}

/**
 * The platforms to capture. Without `--platform` or a config that names them, the flags do: a
 * `--storybook` is for the web. A `--device` is one of the config to run again, so without
 * `--platform` nothing else is captured with it. A flag for a platform that is not captured is an error, since what
 * it asks for would otherwise not happen without a word.
 */
export function platformsOf(
  flags: TargetFlags,
  config: ProjectConfig | null,
): CapturePlatformName[] {
  const named = capturePlatforms.filter(
    (platform) => passed(flags, platformFlags[platform]).length > 0,
  );
  const isOpen = flags.platforms === undefined && config?.platforms === undefined;
  if (isOpen && named.length > 0) return named;
  const isRerun = flags.platforms === undefined && flags.device !== undefined;
  const platforms = selectPlatforms(isRerun ? ['ios'] : flags.platforms, config);
  for (const platform of named) {
    if (platforms.includes(platform)) continue;
    const [flag] = passed(flags, platformFlags[platform]);
    refuse(
      `${flag} is for ${platform}, and ${chosenBy(flags)} names only ${platforms.join(' and ')}: ` +
        `pass --platform ${platform}, or leave ${flag} out`,
    );
  }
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
