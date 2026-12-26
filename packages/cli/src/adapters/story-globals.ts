import { isDeepStrictEqual } from 'node:util';

import type { CaptureMode } from '@targus/core';
import { z } from 'zod';

import { decodedPayload, telejsonUndefined, type ChannelEvent } from './channel-events.ts';

type Globals = Readonly<Record<string, unknown>>;

const Globals = z.record(z.string(), z.unknown());

/** Storybook's `globalsUpdated`. `userGlobals` leaves out what a story sets for itself. */
const UpdatedPayload = z.object({ initialGlobals: Globals, userGlobals: Globals });

/**
 * The Storybook globals of one connected app: the project's own, and the ones in force, which a
 * mode or a story may have changed (ADR 0062).
 */
export class StoryGlobals {
  private initial: Globals = {};
  private current: Globals = {};

  observe(event: ChannelEvent): void {
    if (event.type !== 'globalsUpdated') return;
    const parsed = UpdatedPayload.safeParse(decodedPayload(event));
    if (!parsed.success) return;
    this.initial = parsed.data.initialGlobals;
    this.current = parsed.data.userGlobals;
  }

  /**
   * What `updateGlobals` has to change so that `wanted` is in force on top of the project's own
   * globals, and nothing else is; null when that is so already.
   */
  update(wanted: CaptureMode['globals']): Globals | null {
    const target: Globals = { ...this.initial, ...wanted };
    const names = new Set([...Object.keys(this.current), ...Object.keys(target)]);
    const changes = [...names]
      .filter((name) => !isDeepStrictEqual(this.current[name], target[name]))
      // Storybook puts a global back to its initial value when it is told `undefined`.
      .map((name) => [name, target[name] ?? telejsonUndefined] as const);
    return changes.length === 0 ? null : Object.fromEntries(changes);
  }
}
