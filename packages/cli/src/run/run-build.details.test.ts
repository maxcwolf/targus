import { createFakeClock, createFakeIdGenerator, isBlankPng } from '@targus/core';
import { expect, it } from 'vitest';

import { compareWithCore } from '../capture/compare-images.ts';
import { sha256Hex } from '../capture/png.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { runBuild } from './run-build.ts';
import { createFakeTargusApi } from './targus-api.fake.ts';

const png = encodeSolidPng(10, 10, [255, 255, 255, 255]);
const hash = sha256Hex(png);
const captured = {
  ...{ id: 'button--primary', variant: 'default', title: 'Button', name: 'Primary' },
  ...{ png, hash, width: 10, height: 10, renderMs: 1, captureMs: 1, attempts: 1 },
  ...{ stable: true, blank: null, error: null },
};
const story = {
  ...{ title: 'Button', sourcePath: null, description: 'The main button.' },
  ...{ args: [{ name: 'label', value: '"Save"' }], play: 'none' as const },
};
const details = {
  version: 1 as const,
  components: { Button: { description: null, props: [] } },
  stories: { 'button--primary': story },
  thumbnails: {},
};

it('stores the details of the stories before the results finish the build', async () => {
  const api = createFakeTargusApi();
  await runBuild({
    report: {
      ...{ stories: [captured], skipped: [], details },
      ...{ startedAt: '2026-11-04T10:00:00.000Z', durationMs: 1000 },
    },
    git: { sha: 'a'.repeat(40), mergeBaseSha: null, ancestors: [] },
    ci: { branch: 'main', prNumber: null, trigger: 'main' },
    device: 'iPhone 16',
    appearance: 'light',
    api,
    clock: createFakeClock(),
    ids: createFakeIdGenerator('run'),
    compareImages: compareWithCore,
    hash: sha256Hex,
    isBlank: isBlankPng,
  });
  expect(api.calls.map(({ method }) => method)).toEqual([
    'createBuild',
    'putBuildStories',
    'uploadImage',
    'submitResults',
  ]);
  expect(api.callsOf('putBuildStories')[0]?.stories).toEqual(details);
});
