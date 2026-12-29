import { makeThumbnail, TargusError, type Clock } from '@targus/core';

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

/** Send every item, several at a time, and say now and then how far it is. */
async function sendAll<Item>(
  { clock, log }: Pick<UploadInput, 'clock' | 'log'>,
  noun: string,
  items: readonly Item[],
  send: (item: Item) => Promise<unknown>,
): Promise<void> {
  const total = items.length;
  if (total > 0) log(`uploading ${total} ${total === 1 ? noun : `${noun}s`}`);
  let done = 0;
  let told = clock.now().getTime();
  await inParallel(items, imageWorkers(), async (item) => {
    await send(item);
    done += 1;
    const now = clock.now().getTime();
    if (now - told < progressMs || done === total) return;
    told = now;
    log(`uploaded ${done} of ${total} ${noun}s`);
  });
}

/** Upload what the server lacks plus every diff image, and answer their hashes. */
export async function uploadImages(
  input: UploadInput,
  captured: readonly CapturedStory[],
  missing: readonly string[],
  diffs: readonly DiffImage[],
): Promise<string[]> {
  const images = toSend(captured, missing, diffs);
  await sendAll(input, 'image', images, ({ hash, png }) => input.api.uploadImage(hash, png));
  return images.map(({ hash }) => hash);
}

export interface UploadThumbnailsInput extends Omit<UploadInput, 'api'> {
  readonly api: Pick<TargusApi, 'getImage' | 'uploadThumbnail'>;
  readonly warn?: ((message: string) => void) | undefined;
}

/** After this many failures in a row the server is taken to be down: each was tried several times. */
const failuresToGiveUp = imageRequests;

/**
 * Make and upload the thumbnails the server lacks (ADR 0068): of captures, and of images accepted
 * before, which are downloaded. Lists show the images themselves without them, so what goes wrong
 * is one warning, and the next build is asked for the rest.
 */
export async function uploadThumbnails(
  input: UploadThumbnailsInput,
  captured: readonly CapturedStory[],
  missing: readonly string[],
): Promise<void> {
  const { api, warn } = input;
  const captures = new Map(captured.map(({ hash, png }) => [hash, png]));
  const reasons: string[] = [];
  let [stored, inARow] = [0, 0];
  await sendAll(input, 'thumbnail', missing, async (hash) => {
    if (inARow >= failuresToGiveUp) return;
    try {
      const thumbnail = makeThumbnail(captures.get(hash) ?? (await api.getImage(hash)));
      if (thumbnail !== null) await api.uploadThumbnail(hash, thumbnail);
      stored += 1;
      inARow = 0;
    } catch (error) {
      reasons.push(error instanceof Error ? error.message : String(error));
      inARow += 1;
    }
  });
  const [reason] = reasons;
  if (reason === undefined) return;
  const left = `${missing.length - stored} of ${missing.length} thumbnails were not stored`;
  warn?.(`warning: ${left}, so lists load slower until the next build: ${reason}`);
}
