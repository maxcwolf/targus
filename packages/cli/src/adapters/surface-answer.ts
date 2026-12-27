import type { Surface, SurfaceRequest } from '@targus/core';

import { SurfaceError } from '../capture/surface-error.ts';
import { guides } from '../setup/guides.ts';
import type { AppConnection } from './app-connection.ts';
import type { Waits } from './waits.ts';

/**
 * How long the app gets to lay a story out. A long list may keep its JavaScript busy for seconds on
 * a slow machine, and giving up on it would capture the story differently from one run to another.
 */
const timeoutMs = 10_000;

const decoratorGuide = `${guides}/prepare-your-app.md#2-add-the-withtargus-decorator`;

/**
 * Have `app` lay the story out as `request` says, and answer what it measures (ADR 0071). Rejects
 * with a `SurfaceError` when the app cannot, and with any other once it is gone.
 */
export async function surfaceAnswer(
  app: AppConnection | undefined,
  waits: Waits,
  storyId: string,
  request: SurfaceRequest,
): Promise<Surface> {
  // Rejects when the app is gone, which has nothing to do with its decorator.
  await waits.until(() => true, 0);
  if (app?.decorated !== true) throw new SurfaceError(`add withTargus (${decoratorGuide})`);
  if (!app.answersSurface) throw new SurfaceError('update @targus/react-native');
  const answer = await waits.until(app.askSurface(storyId, request), timeoutMs);
  if (answer === undefined) {
    throw new SurfaceError('the app did not answer', 'silence');
  }
  if ('error' in answer) throw new SurfaceError(answer.error, answer.ofStory ? 'story' : 'app');
  const { missingImages, ...surface } = answer;
  if (missingImages !== undefined) app.tracker.setMissingImages(storyId, missingImages);
  return surface;
}
