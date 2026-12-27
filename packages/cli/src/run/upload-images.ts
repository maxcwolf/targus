import { TargusError, type Clock } from '@targus/core';

import { inParallel } from '../capture/in-parallel.ts';
import type { CapturedStory, DiffImage } from './story-result.ts';
import type { TargusApi } from './targus-api.ts';

/** How many requests for images are under way at once: each mostly waits for the network. */
const imageRequests = 6;

/** The workers of `inParallel` for work that is one such request. */
export const imageWorkers = (): readonly unknown[] => Array.from({ length: imageRequests });

/** A log without a line for this long looks like a run that hangs. */
const progressMs = 10_000;

export interface UploadInput {
  readonly api: Pick<TargusApi, 'uploadImage'>;
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

/** The images to send, each once: what the server lacks of the capture, then the diffs. */
function toSend(
  captured: readonly CapturedStory[],
  missing: readonly string[],
  diffs: readonly DiffImage[],
): DiffImage[] {
  const captures = new Map(captured.map(({ hash, png }) => [hash, png]));
  const images = new Map<string, Uint8Array>();
  for (const hash of missing) {
    const png = captures.get(hash);
    if (png === undefined) {
      const message = `the server asked for image ${hash}, which was not captured`;
      throw new TargusError('internal', message);
    }
    images.set(hash, png);
  }
  for (const { hash, png } of diffs) images.set(hash, png);
  return [...images].map(([hash, png]) => ({ hash, png }));
}

/** Upload what the server lacks plus every diff image, and answer their hashes. */
export async function uploadImages(
  { api, clock, log }: UploadInput,
  captured: readonly CapturedStory[],
  missing: readonly string[],
  diffs: readonly DiffImage[],
): Promise<string[]> {
  const images = toSend(captured, missing, diffs);
  const total = images.length;
  if (total > 0) log(`uploading ${total} ${total === 1 ? 'image' : 'images'}`);
  let done = 0;
  let told = clock.now().getTime();
  await inParallel(images, imageWorkers(), async ({ hash, png }) => {
    await api.uploadImage(hash, png);
    done += 1;
    const now = clock.now().getTime();
    if (now - told < progressMs || done === total) return;
    told = now;
    log(`uploaded ${done} of ${total} images`);
  });
  return images.map(({ hash }) => hash);
}
