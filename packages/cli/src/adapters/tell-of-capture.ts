import type { AppConnection } from './app-connection.ts';
import type { Waits } from './waits.ts';

/**
 * Tell an app that does not know it, as none does on Android, that this is a capture (ADR 0072), and
 * have Storybook draw the story again that it opened before it knew. Answers the app when that story
 * is to be waited for: null when the app knew already, has no `withTargus`, or has an older one, which
 * does not answer.
 */
export async function tellOfCapture(
  app: AppConnection | undefined,
  waits: Waits,
  timeoutMs: number,
): Promise<AppConnection | null> {
  const isReady = () => app?.supportsCapture === true;
  if (app?.decorated !== true || isReady()) return null;
  app.startCapture();
  const isAwake = app.ping();
  await waits.until(() => isReady() || isAwake() || undefined, timeoutMs);
  if (!isReady()) return null;
  app.updateGlobals({});
  return app;
}
