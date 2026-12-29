import { describe, expect, it } from 'vitest';

import { maxReviewSnapshots, ReviewRequest, ReviewSnapshotsRequest } from './review.ts';

describe('ReviewRequest', () => {
  it('takes a reason with a denial only', () => {
    const parses = (request: unknown): boolean => ReviewRequest.safeParse(request).success;

    expect(ReviewRequest.parse({ decision: 'deny', reason: ' too low ' })).toEqual({
      decision: 'deny',
      reason: 'too low',
    });
    expect(['approve', 'deny', 'undo'].map((decision) => parses({ decision }))).toEqual([
      true,
      true,
      true,
    ]);
    expect(parses({ decision: 'approve', reason: 'fine' })).toBe(false);
    expect(parses({ decision: 'undo', reason: 'oops' })).toBe(false);
    expect(parses({ decision: 'deny', reason: ' ' })).toBe(false);
  });
});

describe('ReviewSnapshotsRequest', () => {
  it('takes a decision and the snapshots it applies to', () => {
    const request = { decision: 'deny', snapshotIds: ['a', 'b'] };
    expect(ReviewSnapshotsRequest.parse(request)).toEqual(request);
    expect(ReviewSnapshotsRequest.parse({ ...request, onlyPending: true }).onlyPending).toBe(true);
  });

  it('needs at least one snapshot, at most the limit, and a known decision', () => {
    const ids = (count: number): string[] =>
      Array.from({ length: count }, (_, i) => `s${String(i)}`);
    const parses = (request: unknown): boolean => ReviewSnapshotsRequest.safeParse(request).success;

    expect(parses({ decision: 'approve', snapshotIds: ids(maxReviewSnapshots) })).toBe(true);
    expect(parses({ decision: 'approve', snapshotIds: ids(maxReviewSnapshots + 1) })).toBe(false);
    expect(parses({ decision: 'approve', snapshotIds: [] })).toBe(false);
    expect(parses({ decision: 'approve', snapshotIds: [''] })).toBe(false);
    expect(parses({ decision: 'maybe', snapshotIds: ['a'] })).toBe(false);
    expect(parses({ decision: 'approve' })).toBe(false);
  });
});
