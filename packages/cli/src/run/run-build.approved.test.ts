import { createFakeClock, createFakeIdGenerator, isBlankPng } from '@targus/core';
import { describe, expect, it } from 'vitest';

import type { CaptureResult } from '../capture/capture-stories.ts';
import { compareWithCore } from '../capture/compare-images.ts';
import { sha256Hex } from '../capture/png.ts';
import { encodeRgbaPng, encodeSolidPng, type Rgba } from '../capture/solid-png.fake.ts';
import { defaultStoryDiff, type StoryDiff } from '../capture/story-diff.ts';
import { runBuild } from './run-build.ts';
import { createFakeTargusApi } from './targus-api.fake.ts';

// A capture that is not the baseline is measured against the image approved in its place as well, so
// that noise does not ask for the same review again (ADR 0056).
const white: Rgba = [255, 255, 255, 255];
const black: Rgba = [0, 0, 0, 255];
const size = 40;

/** White, with a black square of `side` pixels at (x, x). */
const square = (x: number, side: number): Uint8Array =>
  encodeRgbaPng(size, size, (column, row) =>
    column >= x && column < x + side && row >= x && row < x + side ? black : white,
  );

const baseline = encodeSolidPng(size, size, white);
const approved = square(4, 8);
/** 17 pixels more than `approved`. */
const almostApproved = square(4, 9);

function captured(png: Uint8Array, diff: Partial<StoryDiff> = {}, stable = true): CaptureResult {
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

async function judge(
  story: CaptureResult,
  baselines: Record<string, Uint8Array> = { s: baseline },
  approvedImages: readonly Uint8Array[] = [approved],
) {
  const api = createFakeTargusApi({ baselines, approvedImages: { s: approvedImages } });
  const output = await runBuild({
    report: { stories: [story], skipped: [], startedAt: '2026-12-26T10:00:00.000Z', durationMs: 1 },
    git: { sha: 'a'.repeat(40), mergeBaseSha: null, ancestors: [] },
    ci: { branch: 'feature/x', prNumber: 3, trigger: 'pr' },
    device: 'iPhone 16',
    appearance: 'light',
    api,
    clock: createFakeClock(),
    ids: createFakeIdGenerator('run'),
    compareImages: compareWithCore,
    hash: sha256Hex,
    isBlank: isBlankPng,
  });
  return { result: output.results[0], api };
}

describe('runBuild with an approved image', () => {
  it('names the approved image that a changed story still matches', async () => {
    const { result } = await judge(captured(almostApproved));

    expect(result).toMatchObject({
      state: 'changed',
      baselineHash: sha256Hex(baseline),
      diffPixels: 81,
      matchedApprovalHash: sha256Hex(approved),
    });
    expect(result?.diffHash).not.toBeNull();
  });

  it('does the same for a new story, which has no baseline', async () => {
    const { result } = await judge(captured(almostApproved), {});

    expect(result).toMatchObject({
      state: 'new',
      baselineHash: null,
      diffPixels: null,
      matchedApprovalHash: sha256Hex(approved),
    });
  });

  it('names none when the story changed again', async () => {
    const { result } = await judge(captured(square(4, 16)));

    expect(result).toMatchObject({ state: 'changed', matchedApprovalHash: null });
  });

  it('tries every approved image, the last approved one first, until one matches', async () => {
    const oldest = square(30, 4);
    const newest = square(20, 8);

    const { result, api } = await judge(captured(almostApproved), {}, [oldest, approved, newest]);

    expect(result).toMatchObject({ state: 'new', matchedApprovalHash: sha256Hex(approved) });
    expect(api.callsOf('getImage').map(({ hash }) => hash)).toEqual(
      [newest, approved].map(sha256Hex),
    );
  });

  it('does not look at it for a story that still matches its baseline', async () => {
    const { result, api } = await judge(captured(square(0, 2)));

    expect(result).toMatchObject({ state: 'unchanged', matchedApprovalHash: null });
    expect(api.callsOf('getImage').map(({ hash }) => hash)).toEqual([sha256Hex(baseline)]);
  });
});

describe('runBuild with an approved image and a story that never holds still', () => {
  it('is unstable against the approved image when all that moved never held still', async () => {
    const movingRegions = [{ x: 20, y: 20, width: 20, height: 20 }];
    const moved = encodeRgbaPng(size, size, (column, row) => {
      const inApproved = column >= 4 && column < 12 && row >= 4 && row < 12;
      return inApproved || (column >= 30 && row >= 30) ? black : white;
    });

    const { result } = await judge(captured(moved, { movingRegions }, false));

    expect(result).toMatchObject({
      state: 'unstable',
      baselineHash: sha256Hex(approved),
      matchedApprovalHash: sha256Hex(approved),
      diffPixels: 0,
    });
  });
});
