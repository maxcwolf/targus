import { createFakeClock } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { imageWorkers, uploadImages, uploadThumbnails } from './upload-images.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import type { CapturedStory } from './story-result.ts';

const png = Uint8Array.of(1);
const hashOf = (index: number) => String(index).padStart(64, '0');

function captured(count: number): CapturedStory[] {
  return Array.from({ length: count }, (_, index) => ({
    ...{ id: `s--${index}`, variant: 'default', title: 'S', name: 'One', png },
    ...{ hash: hashOf(index), width: 1, height: 1, renderMs: 1, captureMs: 1, attempts: 1 },
    ...{ stable: true, blank: null, error: null },
  }));
}

/** An upload of `count` images, `ms` each, and what became of it. */
async function upload(count: number, ms = 0) {
  const clock = createFakeClock();
  const lines: string[] = [];
  const running = { now: 0, most: 0 };
  const uploadImage = async (hash: string) => {
    running.now += 1;
    running.most = Math.max(running.most, running.now);
    await new Promise((resolve) => setImmediate(resolve));
    clock.advance(ms);
    running.now -= 1;
    return { hash, stored: true };
  };
  const stories = captured(count);
  const uploaded = await uploadImages(
    { api: { uploadImage }, clock, log: (line) => lines.push(line) },
    stories,
    stories.map(({ hash }) => hash),
    stories.slice(0, 1),
  );
  return { uploaded, lines, most: running.most };
}

describe('uploadImages', () => {
  it('sends several at a time and answers each hash once, in the order they were asked for', async () => {
    const { uploaded, most } = await upload(20);

    expect(most).toBe(imageWorkers().length);
    expect(most).toBeGreaterThan(1);
    expect(uploaded).toEqual(Array.from({ length: 20 }, (_, index) => hashOf(index)));
  });

  it('says how many there are, and about every ten seconds how far it is', async () => {
    expect((await upload(1)).lines).toEqual(['uploading 1 image']);
    expect((await upload(0)).lines).toEqual([]);

    expect((await upload(30, 1000)).lines).toEqual([
      'uploading 30 images',
      'uploaded 10 of 30 images',
      'uploaded 20 of 30 images',
    ]);
  });
});

/** Sends `count` thumbnails to a server that refuses those of `refused`. */
async function sendThumbnails(count: number, refused: (index: number) => boolean) {
  // The smallest shape that gets a thumbnail, to keep the test fast.
  const large = encodeSolidPng(100, 521, [0, 0, 0, 255]);
  const stories = captured(count).map((story) => ({ ...story, png: large }));
  const [tried, stored, warnings]: [string[], string[], string[]] = [[], [], []];
  const uploadThumbnail = (hash: string) => {
    tried.push(hash);
    if (refused(Number(hash))) return Promise.reject(new Error(`no ${Number(hash)}`));
    stored.push(hash);
    return Promise.resolve({ hash, stored: true });
  };
  const getImage = () => Promise.reject(new Error('it was captured'));
  await uploadThumbnails(
    {
      ...{ api: { uploadThumbnail, getImage }, clock: createFakeClock(), log: () => undefined },
      warn: (message) => warnings.push(message),
    },
    stories,
    stories.map(({ hash }) => hash),
  );
  return { tried, stored, warnings };
}

describe('uploadThumbnails', () => {
  it('goes on with the others when some fail, and says so once', async () => {
    const { stored, warnings } = await sendThumbnails(20, (index) => index % 5 === 0);

    expect(stored).toHaveLength(16);
    expect(warnings).toEqual([
      'warning: 4 of 20 thumbnails were not stored, so lists load slower until the next build: no 0',
    ]);
  });

  it('gives up on a server that takes none', async () => {
    const { tried, warnings } = await sendThumbnails(50, () => true);

    expect(tried.length).toBeLessThan(2 * imageWorkers().length);
    expect(warnings).toEqual([expect.stringContaining('50 of 50 thumbnails')]);
  });
});
