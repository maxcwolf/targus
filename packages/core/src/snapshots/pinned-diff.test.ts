import { describe, expect, it } from 'vitest';

import { compareSnapshot, defaultMaxDiffPixels } from './compare-snapshot.ts';
import { pinnedDiff } from './pinned-diff.ts';

const older = 'a'.repeat(64);
const denied = 'b'.repeat(64);
const capture = 'c'.repeat(64);
const diff = 'd'.repeat(64);

/** What the CLI submits: `diffPixels` of a million, or null for a story it did not diff. */
function result(
  baselineHash: string | null,
  diffPixels: number | null,
  diffHash: string | null,
  sizeChanged = false,
) {
  const diffRatio = diffPixels === null ? null : diffPixels / 1e6;
  return { imageHash: capture, baselineHash, diffRatio, diffPixels, diffHash, sizeChanged };
}

/** Classify the way the results service does: the pinned diff, against the server's baseline. */
function classify(cli: ReturnType<typeof result>, baselineHash: string | null) {
  const pinned = pinnedDiff(cli, baselineHash);
  const outcome = compareSnapshot({
    current: { imageHash: cli.imageHash, unstable: false, error: null },
    baseline: baselineHash === null ? null : { imageHash: baselineHash },
    diffPixels: pinned.diffPixels,
    sizeChanged: pinned.sizeChanged,
    maxDiffPixels: defaultMaxDiffPixels,
    approvals: [],
  });
  return { ...pinned, ...outcome };
}

describe('pinnedDiff', () => {
  it('keeps the diff measured against the baseline the server compares with', () => {
    expect(pinnedDiff(result(older, 40, diff), older)).toEqual({
      diffRatio: 0.00004,
      diffPixels: 40,
      diffHash: diff,
      sizeChanged: false,
      baselineMoved: false,
    });
    expect(pinnedDiff(result(null, null, null), null)).toEqual({
      diffRatio: null,
      diffPixels: null,
      diffHash: null,
      sizeChanged: false,
      baselineMoved: false,
    });
  });

  it('drops a diff measured against another baseline', () => {
    expect(pinnedDiff(result(denied, 40, diff), older)).toEqual({
      diffRatio: null,
      diffPixels: null,
      diffHash: null,
      sizeChanged: false,
      baselineMoved: true,
    });
  });

  it('drops the diff when a baseline appeared or disappeared during the run', () => {
    expect(pinnedDiff(result(null, null, null), older).baselineMoved).toBe(true);
    expect(pinnedDiff(result(older, 40, diff, true), null)).toEqual({
      diffRatio: null,
      diffPixels: null,
      diffHash: null,
      sizeChanged: false,
      baselineMoved: true,
    });
  });

  it('measures 0 when the capture is the new baseline itself', () => {
    expect(pinnedDiff(result(denied, 40, diff, true), capture)).toEqual({
      diffRatio: 0,
      diffPixels: 0,
      diffHash: null,
      sizeChanged: false,
      baselineMoved: true,
    });
  });
});

describe('pinnedDiff with compareSnapshot: the baseline is denied while the run is open', () => {
  it('stores a capture of the denied image as changed, not unchanged', () => {
    // The CLI was offered `denied`, saw the same hash and measured 0. A reviewer then denied it
    // on the baseline build, so the server compares with the image before it.
    const cli = {
      imageHash: denied,
      baselineHash: denied,
      diffRatio: 0,
      diffPixels: 0,
      diffHash: null,
      sizeChanged: false,
    };

    expect(classify(cli, older)).toEqual({
      diffRatio: null,
      diffPixels: null,
      diffHash: null,
      sizeChanged: false,
      baselineMoved: true,
      state: 'changed',
      review: 'pending',
    });
  });

  it('never classifies an small diff of another image as unchanged', () => {
    expect(classify(result(denied, defaultMaxDiffPixels, diff), older)).toMatchObject({
      state: 'changed',
      diffRatio: null,
      diffHash: null,
    });
    expect(classify(result(older, defaultMaxDiffPixels, diff), older)).toMatchObject({
      state: 'unchanged',
      diffPixels: defaultMaxDiffPixels,
      diffHash: diff,
    });
  });

  it('makes a story whose baseline disappeared new, without a diff', () => {
    expect(classify(result(older, 40, diff), null)).toMatchObject({
      state: 'new',
      diffRatio: null,
      diffHash: null,
    });
  });

  it('stores a size change against the same baseline as changed', () => {
    expect(classify(result(older, 10, diff, true), older)).toMatchObject({ state: 'changed' });
  });
});
