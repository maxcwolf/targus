import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildStatus } from '../build-status.ts';
import { TargusError } from '../errors.ts';
import { removedImageHash } from '../contracts/approval.ts';
import {
  approvedImagesFrom,
  compareSnapshot,
  defaultMaxDiffPixels,
  isWithinDiffLimit,
  removedOutcome,
  type CompareSnapshotInput,
} from './compare-snapshot.ts';

const before = 'a'.repeat(64);
const after = 'b'.repeat(64);
const other = 'c'.repeat(64);

function input(overrides: Partial<CompareSnapshotInput> = {}): CompareSnapshotInput {
  return {
    current: { imageHash: after, unstable: false, error: null },
    baseline: { imageHash: before },
    diffPixels: 5000,
    sizeChanged: false,
    maxDiffPixels: 20,
    approvals: [],
    ...overrides,
  };
}

describe('compareSnapshot', () => {
  it('marks a story missing from the build as removed, which needs no review', () => {
    expect(compareSnapshot(input({ current: null }))).toEqual({
      state: 'removed',
      review: 'approved',
    });
  });

  it('marks a story missing from the baseline as new and pending', () => {
    expect(compareSnapshot(input({ baseline: null, diffPixels: null }))).toEqual({
      state: 'new',
      review: 'pending',
    });
  });

  it('auto-approves a new story whose image was approved as new before', () => {
    const approvals = [{ fromHash: null, toHash: after }];

    expect(compareSnapshot(input({ baseline: null, approvals }))).toEqual({
      state: 'new',
      review: 'approved',
    });
  });

  it('does not carry a changed-story approval over to a new story', () => {
    const approvals = [{ fromHash: before, toHash: after }];

    expect(compareSnapshot(input({ baseline: null, approvals })).review).toBe('pending');
  });
});

describe('compareSnapshot against a baseline', () => {
  it('is unchanged when the hashes match, whatever the diff', () => {
    const result = compareSnapshot(input({ baseline: { imageHash: after }, diffPixels: null }));

    expect(result).toEqual({ state: 'unchanged', review: 'approved' });
  });

  it('is unchanged while no more pixels differ than the limit', () => {
    expect(defaultMaxDiffPixels).toBe(20);
    expect(compareSnapshot(input({ diffPixels: 0 })).state).toBe('unchanged');
    expect(compareSnapshot(input({ diffPixels: 20 })).state).toBe('unchanged');
    expect(compareSnapshot(input({ diffPixels: 21 })).state).toBe('changed');
    expect(compareSnapshot(input({ diffPixels: 1, maxDiffPixels: 0 })).state).toBe('changed');
  });

  it('is changed when the size changed, however few pixels that adds', () => {
    expect(compareSnapshot(input({ diffPixels: 10, sizeChanged: true })).state).toBe('changed');
    expect(isWithinDiffLimit({ diffPixels: 0, sizeChanged: true }, 20)).toBe(false);
  });

  it('is changed when the hashes differ and no diff was computed', () => {
    expect(compareSnapshot(input({ diffPixels: null })).state).toBe('changed');
  });

  it('never blocks on an unstable story', () => {
    const current = { imageHash: after, unstable: true, error: null };

    expect(compareSnapshot(input({ current }))).toEqual({ state: 'unstable', review: 'approved' });
  });

  it('keeps the unstable mark on a story within the limit', () => {
    const current = { imageHash: after, unstable: true, error: null };

    expect(compareSnapshot(input({ current, diffPixels: 3 })).state).toBe('unstable');
  });

  it('keeps an unstable story unchanged when nothing moved', () => {
    const current = { imageHash: before, unstable: true, error: null };

    expect(compareSnapshot(input({ current })).state).toBe('unchanged');
  });

  it('leaves a change pending without a matching approval', () => {
    const approvals = [
      { fromHash: other, toHash: after },
      { fromHash: before, toHash: other },
      { fromHash: null, toHash: after },
    ];

    expect(compareSnapshot(input({ approvals }))).toEqual({ state: 'changed', review: 'pending' });
  });

  it('auto-approves a change whose exact hash pair was approved before', () => {
    const approvals = [{ fromHash: before, toHash: after }];

    expect(compareSnapshot(input({ approvals }))).toEqual({ state: 'changed', review: 'approved' });
  });
});

describe('compareSnapshot errored stories', () => {
  it('marks a story whose render errored as error, pending but not approvable', () => {
    const current = { imageHash: after, unstable: false, error: 'render timed out' };

    expect(compareSnapshot(input({ current }))).toEqual({ state: 'error', review: 'pending' });
  });

  it('accepts an errored capture with no image hash', () => {
    const current = { imageHash: null, unstable: false, error: 'TypeError: boom' };

    expect(compareSnapshot(input({ current }))).toEqual({ state: 'error', review: 'pending' });
    expect(compareSnapshot(input({ current, baseline: null })).state).toBe('error');
  });

  it('ignores a matching approval and a missing baseline for an errored story', () => {
    const current = { imageHash: after, unstable: true, error: 'render timed out' };
    const approvals = [{ fromHash: null, toHash: after }];

    expect(compareSnapshot(input({ current, baseline: null, approvals }))).toEqual({
      state: 'error',
      review: 'pending',
    });
  });
});

describe('compareSnapshot invalid input', () => {
  it('refuses a story that is in neither the build nor the baseline', () => {
    expect(() => compareSnapshot(input({ current: null, baseline: null }))).toThrow(
      /capture or a baseline/,
    );
  });

  it('refuses a capture with neither an error nor an image hash', () => {
    const current = { imageHash: null, unstable: false, error: null };

    expect(() => compareSnapshot(input({ current }))).toThrow(/needs an image hash/);
    expect(() => compareSnapshot(input({ current, baseline: null }))).toThrow(TargusError);
  });
});

const hashArb = fc.constantFrom(before, after, other);
const comparisonArb = fc.record({
  fromHash: fc.option(hashArb, { nil: null }),
  toHash: hashArb,
  unstable: fc.boolean(),
  diffPixels: fc.option(fc.nat(), { nil: null }),
  sizeChanged: fc.boolean(),
  maxDiffPixels: fc.nat(),
});

type Comparison = typeof comparisonArb extends fc.Arbitrary<infer T> ? T : never;

const errorArb = fc.string({ minLength: 1 });

describe('compareSnapshot properties', () => {
  /** The outcome of a comparison whose hash pair has an approval. */
  const approved = (comparison: Comparison, error: string | null = null) => {
    const { fromHash, toHash, unstable, ...diff } = comparison;
    return compareSnapshot({
      ...diff,
      current: { imageHash: toHash, unstable, error },
      baseline: fromHash === null ? null : { imageHash: fromHash },
      approvals: [{ fromHash, toHash }],
    });
  };

  it('yields error for any capture with a non-null error', () => {
    fc.assert(
      fc.property(comparisonArb, errorArb, (comparison, error) => {
        expect(approved(comparison, error).state).toBe('error');
      }),
    );
  });

  it('never leaves a story pending once its hash pair is approved', () => {
    fc.assert(
      fc.property(comparisonArb, (comparison) => {
        expect(approved(comparison).review).not.toBe('pending');
      }),
    );
  });

  it('never yields a pending build when every non-error capture is approved', () => {
    fc.assert(
      fc.property(fc.array(comparisonArb, { maxLength: 10 }), (comparisons) => {
        const snapshots = comparisons.map((comparison) => ({
          ...approved(comparison),
          reviewedBy: null,
          confirmRemoval: false,
          matchedApprovalHash: null,
        }));

        expect(buildStatus(snapshots).status).not.toBe('pending');
        expect(buildStatus(snapshots).conclusion).toBe('success');
      }),
    );
  });
});

describe('compareSnapshot with a capture that looks like an approved image', () => {
  const matched = { imageHash: after, unstable: false, error: null, matchedApprovalHash: other };

  it.each([
    ['changed', { imageHash: before }, before],
    ['new', null, null],
  ] as const)('approves a %s story for the approval of that image', (state, baseline, fromHash) => {
    const approvals = [{ fromHash, toHash: other }];

    expect(compareSnapshot(input({ current: matched, baseline, approvals }))).toEqual({
      state,
      review: 'approved',
    });
  });

  it('asks for a review when that approval does not exist, or no longer', () => {
    const approvals = [{ fromHash: null, toHash: other }];

    expect(compareSnapshot(input({ current: matched, approvals })).review).toBe('pending');
  });
});

describe('removedOutcome', () => {
  it('needs no review, unless the build lost most of its stories', () => {
    expect(removedOutcome(before, false, [])).toEqual({ state: 'removed', review: 'approved' });
    expect(removedOutcome(before, true, [])).toEqual({ state: 'removed', review: 'pending' });
  });

  it('carries an approved removal of the same image forward', () => {
    const approvals = [{ fromHash: before, toHash: removedImageHash }];

    expect(removedOutcome(before, true, approvals).review).toBe('approved');
    expect(removedOutcome(after, true, approvals).review).toBe('pending');
  });
});

describe('approvedImagesFrom', () => {
  it('is every image approved in place of the given one, but never a removal', () => {
    const approvals = [
      { fromHash: before, toHash: after },
      { fromHash: before, toHash: other },
      { fromHash: null, toHash: after },
      { fromHash: before, toHash: removedImageHash },
    ];

    expect(approvedImagesFrom(approvals, before)).toEqual([after, other]);
    expect(approvedImagesFrom(approvals, null)).toEqual([after]);
    expect(approvedImagesFrom(approvals, after)).toEqual([]);
  });
});
