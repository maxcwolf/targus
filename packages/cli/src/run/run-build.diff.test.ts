import { compareSnapshot, createFakeClock, createFakeIdGenerator, isBlankPng } from '@targus/core';
import { describe, expect, it } from 'vitest';

import type { CaptureResult } from '../capture/capture-stories.ts';
import { compareWithCore } from '../capture/compare-images.ts';
import { sha256Hex } from '../capture/png.ts';
import { encodeRgbaPng, encodeSolidPng, type Rgba } from '../capture/solid-png.fake.ts';
import { defaultStoryDiff, type StoryDiff } from '../capture/story-diff.ts';
import { runBuild, type RunBuildInput } from './run-build.ts';
import { createFakeTargusApi, type FakeTargusApi } from './targus-api.fake.ts';

// How each story's own diff settings, and what it must ignore, reach the result (ADR 0055).
const white: Rgba = [255, 255, 255, 255];
const black: Rgba = [0, 0, 0, 255];
const size = 40;
const baseline = encodeSolidPng(size, size, white);

/** White, with a black square of `side` pixels at (x, x). */
const square = (x: number, side: number): Uint8Array =>
  encodeRgbaPng(size, size, (column, row) =>
    column >= x && column < x + side && row >= x && row < x + side ? black : white,
  );

function captured(png: Uint8Array, diff: Partial<StoryDiff>, stable = true): CaptureResult {
  return {
    id: 's',
    variant: 'default',
    title: 'T',
    name: 's',
    png,
    hash: sha256Hex(png),
    width: size,
    height: size,
    renderMs: 1,
    captureMs: 1,
    attempts: 1,
    stable,
    blank: false,
    error: null,
    diff: { ...defaultStoryDiff, ...diff },
  };
}

const inputFor = (api: FakeTargusApi, story: CaptureResult): RunBuildInput => ({
  report: { stories: [story], skipped: [], startedAt: '2026-12-26T10:00:00.000Z', durationMs: 1 },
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

/** The result of one story with a white baseline. */
async function judge(story: CaptureResult, baselines = { s: baseline }) {
  return (await runBuild(inputFor(createFakeTargusApi({ baselines }), story))).results[0];
}

describe('runBuild with a story that says how it is diffed', () => {
  it('leaves out what it ignores, and says so', async () => {
    const ignoredRegions = [{ x: 4, y: 4, width: 8, height: 8 }];

    expect(await judge(captured(square(4, 8), {}))).toMatchObject({
      state: 'changed',
      diffPixels: 64,
      ignoredRegions: [],
    });
    expect(await judge(captured(square(4, 8), { ignoredRegions }))).toMatchObject({
      state: 'unchanged',
      diffPixels: 0,
      ignoredRegions,
    });
  });

  it('compares colours with its tolerance, and records it', async () => {
    const offWhite = encodeSolidPng(size, size, [242, 242, 247, 255]);

    expect(await judge(captured(offWhite, {}))).toMatchObject({
      state: 'unchanged',
      diffPixels: 0,
      diffThreshold: 0.063,
    });
    expect(await judge(captured(offWhite, { threshold: 0.02 }))).toMatchObject({
      state: 'changed',
      diffPixels: size * size,
      diffThreshold: 0.02,
    });
  });

  it('counts a size change of one row as a change, though it is under the limit', async () => {
    const narrow = encodeSolidPng(10, 10, white);
    const taller = { ...captured(encodeSolidPng(10, 11, white), {}), width: 10, height: 11 };

    expect(await judge(taller, { s: narrow })).toMatchObject({
      state: 'changed',
      diffPixels: 10,
      sizeChanged: true,
    });
  });
});

describe('runBuild with a story that never settled', () => {
  const movingRegions = [{ x: 0, y: 0, width: 16, height: 16 }];

  it('stays unstable while what held still matches', async () => {
    expect(await judge(captured(square(4, 8), { movingRegions }, false))).toMatchObject({
      state: 'unstable',
      diffPixels: 0,
      ignoredRegions: movingRegions,
    });
  });

  it('is changed when what held still does not', async () => {
    const result = await judge(captured(square(20, 8), { movingRegions }, false));

    expect(result).toMatchObject({ state: 'changed', diffPixels: 64 });
    expect(result?.diffHash).not.toBeNull();
  });

  it('stays unstable when nothing says what held still', async () => {
    expect(await judge(captured(square(20, 8), {}, false))).toMatchObject({ state: 'unstable' });
  });
});

describe('the server’s limit', () => {
  it('gives the server’s own answer for a story at exactly the limit', async () => {
    const png = square(4, 1);
    const api = createFakeTargusApi({ baselines: { s: baseline }, maxDiffPixels: 1 });
    await runBuild(inputFor(api, captured(png, {})));

    const submitted = api.callsOf('submitResults')[0]?.request;
    const result = submitted?.results[0];
    if (submitted === undefined || result === undefined) throw new Error('expected a result');
    // What results.service.ts runs on the submitted result, with the submitted limit.
    const server = compareSnapshot({
      current: { imageHash: sha256Hex(png), unstable: false, error: null },
      baseline: { imageHash: sha256Hex(baseline) },
      diffPixels: result.diffPixels,
      sizeChanged: result.sizeChanged,
      maxDiffPixels: submitted.maxDiffPixels,
      approvals: [],
    });
    expect(result).toMatchObject({ state: 'unchanged', diffPixels: 1, diffHash: null });
    expect(server.state).toBe(result.state);
  });
});
