import type { CaptureMode, StoryIndexEntry } from '@targus/core';

import { variantName, type DeviceRunSettings, type DeviceSettings } from './device-variants.ts';

/** A capture of a story in other settings than the run's, left to a session of its own. */
export interface DeferredVariant {
  readonly story: StoryIndexEntry;
  readonly mode: CaptureMode | null;
  readonly settings: DeviceSettings;
}

/** Every story in the run's own settings; what a story asks for besides is handed to `defer`. */
interface FirstSession {
  readonly kind: 'first';
  readonly defer: (variant: DeferredVariant) => void;
}

/** The app was started with the device in `settings`, for what waited for them. */
export interface LaterSession {
  readonly kind: 'later';
  readonly settings: DeviceSettings;
  /** The modes to capture a story in; null stands for a story without modes. */
  readonly modesOf: (storyId: string) => readonly (CaptureMode | null)[];
}

/**
 * One start of the app, on a device whose app does not live through a change of the settings: each
 * of them is captured in a session of its own (ADR 0072).
 */
export type DeviceSession = FirstSession | LaterSession;

/** The names of the variants of `storyId` in a later session; null in any other capture. */
export function laterVariants(
  device: DeviceRunSettings & { readonly session?: DeviceSession },
  storyId: string,
): string[] | null {
  const { session } = device;
  if (session?.kind !== 'later') return null;
  return session
    .modesOf(storyId)
    .map((mode) => variantName(mode?.name ?? null, session.settings, device));
}
