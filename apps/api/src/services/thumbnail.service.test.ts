import { describe, expect, it } from 'vitest';

import { captured, imageHash, newProject } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { pngFixture } from '../../test/support/png.ts';
import { uploadImage } from './image.service.ts';
import { getThumbnail, uploadThumbnail, withoutThumbnail } from './thumbnail.service.ts';

async function setup() {
  const deps = createTestDeps({ github: createRecordingGitHub(['octocat']) });
  const mine = await deps.projects.create(newProject('th-mine', { installationId: 1 }));
  const theirs = await deps.projects.create(newProject('th-theirs'));
  const image = await pngFixture(600, 600, 10);
  for (const project of [mine, theirs]) {
    await uploadImage(deps, project, image.hash, image.bytes);
  }
  const reviewer = await signInReviewer(deps, 'octocat');
  const see = async () => {
    const { bytes } = await getThumbnail(deps, reviewer, mine.id, image.hash);
    return new Uint8Array(await new Response(bytes).arrayBuffer());
  };
  return { deps, mine, theirs, image, see };
}

describe('getThumbnail', () => {
  it('never shows what another tenant sent as the thumbnail of the same image', async () => {
    const { deps, theirs, image, see } = await setup();
    const misleading = await pngFixture(1, 1, 200);

    await uploadThumbnail(deps, theirs, image.hash, misleading.bytes);

    expect(await see()).toEqual(image.bytes);
  });

  it('falls back to the image when the bytes of the thumbnail are gone', async () => {
    const { deps, mine, image, see } = await setup();
    const thumbnail = await pngFixture(1, 1, 20);
    await uploadThumbnail(deps, mine, image.hash, thumbnail.bytes);
    expect(await see()).toEqual(thumbnail.bytes);

    await deps.fileStore.delete(mine.id, [thumbnail.hash]);

    expect(await see()).toEqual(image.bytes);
  });

  it('answers not_found when the bytes of the image are gone too', async () => {
    const { deps, image, see } = await setup();
    await deps.imageStore.delete([image.hash]);

    await expect(see()).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('withoutThumbnail', () => {
  const ask = (compared: string[], missing: string[] = []) => ({
    snapshots: [captured('button', imageHash('9')), captured('twin', imageHash('9'))],
    ...{ compared, missing },
  });

  it('asks for that of an accepted image, which lists show in place of a capture as good', async () => {
    const { deps, mine, image } = await setup();
    const small = await pngFixture(20, 20, 10);
    await uploadImage(deps, mine, small.hash, small.bytes);
    const compared = [image.hash, small.hash, image.hash];

    expect(await withoutThumbnail(deps, mine, ask(compared))).toEqual([image.hash]);
    await uploadThumbnail(deps, mine, image.hash, (await pngFixture(1, 1, 20)).bytes);
    expect(await withoutThumbnail(deps, mine, ask(compared))).toEqual([]);
  });

  it('asks once for that of a capture which is yet to be sent', async () => {
    const { deps, mine } = await setup();

    expect(await withoutThumbnail(deps, mine, ask([], [imageHash('9')]))).toEqual([imageHash('9')]);
  });
});
