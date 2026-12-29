import type { FollowOutcome, StoryCaptureParameters } from '@targus/core';

import type { CaptureResult } from './capture-result.ts';
import {
  defaultSettings,
  DeviceSwitch,
  extraSettings,
  otherAppearance,
  variantName,
  type DeviceSettings,
} from './device-variants.ts';
import {
  failedCapture,
  select,
  selecting,
  shootStory,
  type CaptureDevice,
  type CaptureStoryInput,
  type Selecting,
} from './shoot-story.ts';
import { storyErrorMessage } from './story-error.ts';

/** Why the story on screen is not drawn in `settings`; null when it is. */
function whyNot(outcome: FollowOutcome, settings: DeviceSettings, timeoutMs: number) {
  const { appearance, contentSize } = settings;
  if (outcome === 'drawn') return null;
  if (outcome === 'late') {
    return (
      `timeout after ${timeoutMs}ms: the app is still drawing the story in ` +
      `${appearance} mode at text size ${contentSize}`
    );
  }
  return (
    `the app does not go into ${appearance} mode while this story is on screen, though it does with ` +
    'others: see what the story covers the app with, or set `appearances: []` in its parameters.targus'
  );
}

/**
 * Start the app again in `settings`. A story that has opened a native dialog would open a second one
 * over it when it is mounted anew for another text size.
 */
async function restartIn(
  settings: DeviceSettings,
  change: DeviceSwitch,
  { app }: CaptureDevice,
): Promise<void> {
  // What fails here is set again, and fails again, once the app is there.
  const set = (): Promise<void> => change.set(settings).catch(() => undefined);
  await app.relaunch(', to change the text size without its native dialog', set);
  // This story is the first one in it, so for the next one it is no longer new.
  app.takeFresh();
}

/**
 * Bring the story on screen into `settings` and wait until the app has drawn it (ADR 0065). One that
 * failed in the settings before, or on the way to these, is given a new start in them.
 */
async function enterSettings(
  input: CaptureStoryInput,
  device: CaptureDevice,
  change: DeviceSwitch,
  { story, mode }: Pick<Selecting, 'story' | 'mode'>,
  settings: DeviceSettings,
): Promise<void> {
  const { channel, options } = input;
  const isRestarted = channel.dialogOpened === true && change.changesSize(settings);
  if (isRestarted) await restartIn(settings, change, device);
  const why = whyNot(await change.to(settings), settings, options.renderTimeoutMs);
  if (why !== null) throw new Error(why);
  if (!isRestarted && channel.shownStory?.(story.id).kind !== 'error') return;
  const selection = await select(input, story.id, mode);
  if (selection.kind === 'error') throw new Error(storyErrorMessage(selection.message));
}

/**
 * Capture the story on screen once more in each of its extra settings: change the device, let the
 * app follow, and screenshot, with no new selection. The device is put back afterwards, whatever
 * happened, and the app is given the settle time to follow. The story is taken down before that: a
 * new mount would run its play function for nothing, and iOS leaves the screen black when a Modal
 * goes that is still sliding in.
 */
export async function captureSettings(
  input: CaptureStoryInput,
  device: CaptureDevice,
  { story, mode }: Pick<Selecting, 'story' | 'mode'>,
  parameters: StoryCaptureParameters | undefined,
): Promise<CaptureResult[]> {
  const extras = extraSettings(parameters, device);
  if (extras.length === 0) return [];
  const { channel, options } = input;
  const base = defaultSettings(device);
  const change = new DeviceSwitch(device.driver, base, channel, options.renderTimeoutMs);
  const results: CaptureResult[] = [];
  try {
    for (const settings of extras) {
      const variant = variantName(mode?.name ?? null, settings, device);
      const appearance = otherAppearance(settings, device);
      const at: Selecting = { ...selecting(input, story, mode), variant, appearance };
      try {
        await enterSettings(input, device, change, at, settings);
        results.push(await shootStory(input, at, parameters, 0));
      } catch (error) {
        results.push(failedCapture(input, at, error, 0));
      }
    }
  } finally {
    channel.takeDownStory?.();
    await change.to(base);
    await input.sleep(options.settleMs);
  }
  return results;
}
