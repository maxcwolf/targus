import {
  createFakeClock,
  createFakeIdGenerator,
  isBlankPng,
  makeThumbnail,
  thumbnailSize,
} from '@targus/core';
import { expect, it } from 'vitest';

import { compareWithCore } from '../capture/compare-images.ts';
import { sha256Hex } from '../capture/png.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { runBuild } from './run-build.ts';
import { createFakeTargusApi, type FakeTargusApiOptions } from './targus-api.fake.ts';

function captured(id: string, width: number, height: number) {
  const png = encodeSolidPng(width, height, [255, 255, 255, 255]);
  return {
    ...{ id, variant: 'default', title: 'Button', name: id, png, hash: sha256Hex(png) },
    ...{ width, height, renderMs: 1, captureMs: 1, attempts: 1 },
    ...{ stable: true, blank: null, error: null },
  };
}

const [screen, icon] = [captured('screen', 600, 900), captured('icon', 40, 40)];
/** Two stories that look the same are one image. */
const twin = { ...screen, id: 'twin' };

async function run(options: FakeTargusApiOptions = {}, missingThumbnails?: string[]) {
  const api = createFakeTargusApi(options);
  const warnings: string[] = [];
  const createBuild: typeof api.createBuild = async (request) => ({
    ...(await api.createBuild(request)),
    ...(missingThumbnails === undefined ? {} : { missingThumbnails }),
  });
  const output = await runBuild({
    report: {
      ...{ stories: [screen, icon, twin], skipped: [] },
      ...{ startedAt: '2026-11-04T10:00:00.000Z', durationMs: 1000 },
    },
    git: { sha: 'a'.repeat(40), mergeBaseSha: null, ancestors: [] },
    ci: { branch: 'main', prNumber: null, trigger: 'main' },
    device: 'iPhone 16',
    appearance: 'light',
    api: { ...api, createBuild },
    clock: createFakeClock(),
    ids: createFakeIdGenerator('run'),
    compareImages: compareWithCore,
    hash: sha256Hex,
    isBlank: isBlankPng,
    warn: (message) => warnings.push(message),
  });
  return { api, output, warnings, methods: api.calls.map(({ method }) => method) };
}

it('sends the thumbnails the server lacks, once the check has its results', async () => {
  const { api, output, methods, warnings } = await run();

  expect(methods).toEqual([
    ...['createBuild', 'uploadImage', 'uploadImage'],
    ...['submitResults', 'uploadThumbnail'],
  ]);
  expect(thumbnailSize(screen)).toEqual({ width: 347, height: 520 });
  expect([...api.thumbnails]).toEqual([[screen.hash, makeThumbnail(screen.png)]]);
  expect(output.uploaded).toEqual([screen.hash, icon.hash]);
  expect(warnings).toEqual([]);
});

it('sends those of images the server has had for long', async () => {
  const { methods } = await run({ stored: [screen.png, icon.png] });

  expect(methods).toEqual(['createBuild', 'submitResults', 'uploadThumbnail']);
});

it('sends none to a server that asks for none, nor of an image that is small already', async () => {
  expect((await run({}, [])).methods).not.toContain('uploadThumbnail');
  expect((await run({}, [icon.hash])).methods).not.toContain('uploadThumbnail');
});

it('makes that of the accepted image, which lists go on showing, from its bytes', async () => {
  const accepted = captured('screen', 600, 901);

  const { api, warnings } = await run({ stored: [accepted.png] }, [accepted.hash]);

  expect([...api.thumbnails]).toEqual([[accepted.hash, makeThumbnail(accepted.png)]]);
  expect(warnings).toEqual([]);
});

it('publishes the build all the same when they cannot be stored', async () => {
  const { methods, output, warnings } = await run({ uploadThumbnailError: new Error('disk full') });

  expect(methods).toContain('submitResults');
  expect(output.response.checkRun).not.toBeNull();
  expect(warnings).toEqual([
    'warning: 1 of 1 thumbnails were not stored, so lists load slower until the next build: disk full',
  ]);
});
