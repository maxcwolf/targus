import {
  defaultContentSize,
  extraContentSizes,
  type Appearance,
  type ContentSize,
  type DeviceDriver,
  type FollowOutcome,
  type StorybookChannel,
  type StoryCaptureParameters,
} from '@targus/core';

import { defaultVariant } from './variant.ts';

/** What the device itself is set to while a story is captured. */
export interface DeviceSettings {
  readonly appearance: Appearance;
  readonly contentSize: ContentSize;
}

/** How a run captures every story, and the variants of a story that asks for none itself. */
export interface DeviceRunSettings {
  /** The appearance of the default captures. */
  readonly appearance: Appearance;
  /** `platforms.ios.appearances` and `contentSizes` of the targus config. */
  readonly appearances?: readonly Appearance[] | undefined;
  readonly contentSizes?: readonly ContentSize[] | undefined;
}

/** The settings of the default captures. */
export function defaultSettings({ appearance }: DeviceRunSettings): DeviceSettings {
  return { appearance, contentSize: defaultContentSize };
}

/**
 * The settings to capture a story in after its default capture: every appearance with every size
 * (ADR 0062). A list the story sets, an empty one too, takes the place of the project's.
 */
export function extraSettings(
  parameters: StoryCaptureParameters | undefined,
  run: DeviceRunSettings,
): DeviceSettings[] {
  const base = defaultSettings(run);
  const appearances = parameters?.appearances ?? run.appearances ?? [];
  const contentSizes = parameters?.contentSizes ?? run.contentSizes ?? [];
  const sizes = [base.contentSize, ...extraContentSizes(contentSizes)];
  return [...new Set([base.appearance, ...appearances])]
    .flatMap((appearance) => sizes.map((contentSize) => ({ appearance, contentSize })))
    .slice(1);
}

/** The parts that are not the default, joined: `dark`, `ax5`, `compact-dark-ax5`; else `default`. */
export function variantName(
  mode: string | null,
  { appearance, contentSize }: DeviceSettings,
  run: DeviceRunSettings,
): string {
  const parts = [
    ...(mode === null ? [] : [mode]),
    ...(appearance === run.appearance ? [] : [appearance]),
    ...(contentSize === defaultContentSize ? [] : [contentSize]),
  ];
  return parts.length === 0 ? defaultVariant : parts.join('-');
}

/** The appearance that `settings` are named after; null when it is the run's own. */
export const otherAppearance = (
  { appearance }: DeviceSettings,
  run: DeviceRunSettings,
): Appearance | null => (appearance === run.appearance ? null : appearance);

/**
 * Sets the device from one variant to the next, touching only what differs, and waits for the app to
 * follow. What a failed call left behind is not known, so that setting is set again the next time.
 */
export class DeviceSwitch {
  private appearance: Appearance | null;
  private contentSize: ContentSize | null;

  constructor(
    private readonly driver: Pick<DeviceDriver, 'setAppearance' | 'setContentSize'>,
    current: DeviceSettings,
    private readonly channel: Pick<StorybookChannel, 'followSettings'>,
    private readonly timeoutMs: number,
  ) {
    this.appearance = current.appearance;
    this.contentSize = current.contentSize;
  }

  /** Whether `settings` have another text size than the device. */
  changesSize({ contentSize }: DeviceSettings): boolean {
    return ![null, contentSize].includes(this.contentSize);
  }

  /** What the app made of it. One whose channel cannot tell is taken to have drawn it. */
  async to(settings: DeviceSettings): Promise<FollowOutcome> {
    const isOtherSize = this.changesSize(settings);
    const set = (): Promise<void> => this.set(settings);
    if (this.channel.followSettings !== undefined) {
      const wanted = { appearance: settings.appearance, isOtherSize };
      return this.channel.followSettings(set, wanted, this.timeoutMs);
    }
    await set();
    return 'drawn';
  }

  /** Only sets the device, for an app that is not there to follow. */
  async set({ appearance, contentSize }: DeviceSettings): Promise<void> {
    if (this.appearance !== appearance) {
      this.appearance = null;
      await this.driver.setAppearance(appearance);
      this.appearance = appearance;
    }
    if (this.contentSize !== contentSize) {
      this.contentSize = null;
      await this.driver.setContentSize(contentSize);
      this.contentSize = contentSize;
    }
  }
}
