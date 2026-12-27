import { NeverInFrontError } from '../capture/never-in-front-error.ts';
import type { AppConnection } from './app-connection.ts';
import type { Waits } from './waits.ts';

/**
 * Wait until the app says that it is in front: iOS may still show the home screen when the app has
 * drawn its first story (ADR 0065). One that never comes to the front ends the run.
 */
export async function untilInFront(
  app: () => AppConnection | undefined,
  waits: Waits,
  timeoutMs: number,
): Promise<void> {
  const isInFront = () => app()?.isBehind !== true || undefined;
  if ((await waits.until(isInFront, timeoutMs)) === undefined)
    throw new NeverInFrontError(timeoutMs);
}
