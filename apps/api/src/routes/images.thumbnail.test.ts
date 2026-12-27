import { CreateBuildResponse, UploadImageResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { bearer, call, createTestProject, postJson, putPng } from '../../test/support/api.ts';
import {
  captured,
  createBuildRequest,
  imageHash,
  sha,
  storyResult,
} from '../../test/support/fixtures.ts';
import { pngFixture } from '../../test/support/png.ts';
import { getAsReviewer, projectWithBuild } from '../../test/support/review.ts';
import { signIn } from '../../test/support/session.ts';

/** A project that captured one story, and what its CLI and its reviewers do with the picture. */
async function capturedStory(grey: number) {
  const [capture, thumbnail] = await Promise.all([
    pngFixture(300, 600, grey),
    pngFixture(1, 2, grey + 1),
  ]);
  const { token, project } = await projectWithBuild([
    storyResult('button', { imageHash: capture.hash }),
  ]);
  const sent = `/api/images/${capture.hash}`;
  expect((await putPng(sent, token, capture.bytes)).status).toBe(200);
  const shown = `/api/projects/${project.id}/images/${capture.hash}/thumbnail`;
  const { cookie } = await signIn('octocat');
  return {
    ...{ token, capture, thumbnail, shown, icon: await pngFixture(20, 20, grey) },
    putThumbnail: (bytes: Uint8Array, by = token) => putPng(`${sent}/thumbnail`, by, bytes),
    see: (path = shown) => getAsReviewer(path, cookie),
    seeAgain: (etag: string) => call(shown, { headers: { cookie, 'if-none-match': etag } }),
  };
}

const bytesOf = async (response: Response) => new Uint8Array(await response.arrayBuffer());

describe('the thumbnail of an image', () => {
  it('is the image itself until the CLI has sent one', async () => {
    const { capture, thumbnail, putThumbnail, see } = await capturedStory(110);
    expect(await bytesOf(await see())).toEqual(capture.bytes);

    const [first, second] = [
      await putThumbnail(thumbnail.bytes),
      await putThumbnail(thumbnail.bytes),
    ];

    const { hash } = thumbnail;
    expect(UploadImageResponse.parse(await first.json())).toEqual({ hash, stored: true });
    expect(UploadImageResponse.parse(await second.json())).toEqual({ hash, stored: false });
    const read = await see();
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('image/png');
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');
    expect(read.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(await bytesOf(read)).toEqual(thumbnail.bytes);
  });
});

describe('how long a browser keeps the thumbnail of an image', () => {
  it('is minutes for the image that stands in for it, and then the thumbnail is shown', async () => {
    const { capture, thumbnail, putThumbnail, see, seeAgain } = await capturedStory(115);
    const early = await see();
    expect(early.headers.get('cache-control')).toBe('private, max-age=300');
    const etag = early.headers.get('etag') ?? '';
    expect(etag).toBe(`"${capture.hash}"`);

    const same = await seeAgain(etag);
    expect([same.status, same.headers.get('etag')]).toEqual([304, etag]);
    expect((await bytesOf(same)).length).toBe(0);

    await putThumbnail(thumbnail.bytes);
    expect(await bytesOf(await seeAgain(etag))).toEqual(thumbnail.bytes);
  });

  it('is a day for an image that needs none', async () => {
    const { token, icon, shown, see } = await capturedStory(118);
    await putPng(`/api/images/${icon.hash}`, token, icon.bytes);

    const read = await see(shown.replace(/[0-9a-f]{64}/, icon.hash));

    expect(read.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(await bytesOf(read)).toEqual(icon.bytes);
  });
});

describe('the thumbnails a new build asks for', () => {
  it('has that of a capture until it is there', async () => {
    const { token, capture, thumbnail, putThumbnail } = await capturedStory(120);
    const wanted = async () => {
      const small = { ...captured('icon', imageHash('e')), width: 40, height: 40 };
      const snapshots = [captured('button', capture.hash), small];
      const request = createBuildRequest(sha('b'), { snapshots });
      const response = await postJson('/api/builds', token, request);
      return CreateBuildResponse.parse(await response.json()).missingThumbnails;
    };

    expect(await wanted()).toEqual([capture.hash]);
    await putThumbnail(thumbnail.bytes);
    expect(await wanted()).toEqual([]);
  });
});

describe('refusals of thumbnails', () => {
  it('takes only a small PNG', async () => {
    const { putThumbnail } = await capturedStory(130);
    const [wide, tall] = [await pngFixture(481, 1, 1), await pngFixture(1, 521, 1)];

    const [text, high, large, huge] = [
      await putThumbnail(new Uint8Array(40)),
      await putThumbnail(tall.bytes),
      await putThumbnail(wide.bytes),
      await putThumbnail(new Uint8Array(1024 * 1024 + 1)),
    ];

    expect([text.status, high.status, large.status, huge.status]).toEqual([400, 400, 400, 413]);
    expect(await large.json()).toMatchObject({
      error: { message: 'a thumbnail has at most 480x520 pixels' },
    });
  });

  it('is of no image but one the project sent, and shown to nobody else', async () => {
    const { capture, thumbnail, shown, putThumbnail, see } = await capturedStory(140);
    const stranger = await createTestProject();
    const outsider = await signIn('outsider');

    expect((await putThumbnail(thumbnail.bytes, stranger.token)).status).toBe(404);
    expect(await bytesOf(await see())).toEqual(capture.bytes);
    expect((await getAsReviewer(shown, outsider.cookie)).status).toBe(403);
    expect((await call(shown)).status).toBe(401);
    expect((await call(shown, { headers: bearer(stranger.token) })).status).toBe(401);
    expect((await see(shown.replace(capture.hash, imageHash('d')))).status).toBe(404);
    expect((await see(shown.replace(capture.hash, 'x'))).status).toBe(400);
  });
});
