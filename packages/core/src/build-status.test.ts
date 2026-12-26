import { describe, expect, it } from 'vitest';

import {
  buildStatus,
  buildStatusFromTally,
  emptyTally,
  isCountedRight,
  isReviewable,
  isSetAside,
  sumTallies,
  tallySnapshots,
  type CountedSnapshot,
} from './build-status.ts';
import type { ReviewState, SnapshotState } from './contracts/snapshot.ts';

function counted(state: SnapshotState, review: ReviewState): CountedSnapshot {
  return { state, review, reviewedBy: null, confirmRemoval: false };
}

const unchanged = counted('unchanged', 'pending');
const changedPending = counted('changed', 'pending');
const changedApproved = counted('changed', 'approved');
const changedDenied = counted('changed', 'denied');
const newPending = counted('new', 'pending');
const newApproved = counted('new', 'approved');
const removed = counted('removed', 'approved');
const removedPending = counted('removed', 'pending');
const removedDenied = counted('removed', 'denied');
const unstable = counted('unstable', 'pending');
const errored = counted('error', 'pending');
const skipped = counted('skipped', 'approved');

describe('buildStatus', () => {
  it('passes an empty build', () => {
    expect(buildStatus([])).toEqual({
      status: 'passed',
      conclusion: 'success',
      pendingCount: 0,
      deniedCount: 0,
      errorCount: 0,
    });
  });

  it('passes when nothing needs review, ignoring removed and unstable snapshots', () => {
    expect(buildStatus([unchanged, removed, unstable])).toEqual({
      status: 'passed',
      conclusion: 'success',
      pendingCount: 0,
      deniedCount: 0,
      errorCount: 0,
    });
  });

  it('stays pending with an in-progress check while any change awaits review', () => {
    expect(buildStatus([unchanged, changedApproved, changedPending, newPending])).toEqual({
      status: 'pending',
      conclusion: null,
      pendingCount: 2,
      deniedCount: 0,
      errorCount: 0,
    });
  });

  it('is accepted once every change and new story is approved', () => {
    expect(buildStatus([unchanged, changedApproved, newApproved, unstable])).toEqual({
      status: 'accepted',
      conclusion: 'success',
      pendingCount: 0,
      deniedCount: 0,
      errorCount: 0,
    });
  });

  it('fails as soon as any change is denied, even with others pending', () => {
    expect(buildStatus([changedPending, changedDenied, newApproved])).toEqual({
      status: 'denied',
      conclusion: 'failure',
      pendingCount: 1,
      deniedCount: 1,
      errorCount: 0,
    });
  });
});

describe('buildStatus with errored stories', () => {
  it('fails a build with an errored story, which is not counted as awaiting review', () => {
    expect(buildStatus([unchanged, errored])).toEqual({
      status: 'failed',
      conclusion: 'failure',
      pendingCount: 0,
      deniedCount: 0,
      errorCount: 1,
    });
  });

  it('reports failed rather than denied or pending when errors and reviews mix', () => {
    expect(buildStatus([changedDenied, changedPending, errored, errored])).toEqual({
      status: 'failed',
      conclusion: 'failure',
      pendingCount: 1,
      deniedCount: 1,
      errorCount: 2,
    });
  });

  it('fails even when every other change is approved', () => {
    expect(buildStatus([changedApproved, newApproved, unstable, errored]).status).toBe('failed');
  });
});

describe('tallySnapshots', () => {
  it('counts every state and the review of reviewable snapshots only', () => {
    const tally = tallySnapshots([
      unchanged,
      changedPending,
      changedApproved,
      changedDenied,
      newPending,
      newApproved,
      removed,
      unstable,
      errored,
      skipped,
    ]);

    expect(tally).toEqual({
      counts: {
        unchanged: 1,
        changed: 3,
        new: 2,
        removed: 1,
        unstable: 1,
        error: 1,
        skipped: 1,
        quarantined: 0,
      },
      pendingCount: 2,
      deniedCount: 1,
      removalsToConfirm: 0,
    });
  });

  it('is the empty tally for no snapshots', () => {
    expect(tallySnapshots([])).toEqual(emptyTally);
  });
});

describe('buildStatusFromTally', () => {
  it('agrees with buildStatus for every mix', () => {
    const all = [
      unchanged,
      changedPending,
      changedApproved,
      changedDenied,
      newPending,
      newApproved,
      removed,
      unstable,
      errored,
      skipped,
    ];
    for (let mask = 0; mask < 2 ** all.length; mask += 1) {
      const mix = all.filter((_, index) => (mask & (1 << index)) !== 0);
      expect(buildStatusFromTally(tallySnapshots(mix))).toEqual(buildStatus(mix));
    }
  });
});

describe('a removal a reviewer has to confirm', () => {
  it('keeps the build pending until it is decided, and fails it when denied', () => {
    expect(buildStatus([unchanged, removedPending])).toMatchObject({
      status: 'pending',
      pendingCount: 1,
    });
    expect(buildStatus([removed, removedDenied])).toMatchObject({
      status: 'denied',
      deniedCount: 1,
    });
  });

  it('has the build accepted, not passed, once it is approved, also by an earlier build', () => {
    const confirmed = { ...removed, confirmRemoval: true };

    expect(buildStatus([unchanged, confirmed]).status).toBe('accepted');
    expect(isReviewable(confirmed)).toBe(true);
    expect(tallySnapshots([removed, confirmed, removedPending])).toMatchObject({
      counts: { removed: 3 },
      removalsToConfirm: 2,
    });
  });

  // Of a build from before `confirmRemoval`, the decision tells.
  it.each([
    ['removed', 'pending', null, true],
    ['removed', 'denied', 'octocat', true],
    ['removed', 'approved', 'octocat', true],
    ['removed', 'approved', null, false],
    ['changed', 'approved', null, true],
    ['new', 'pending', null, true],
    ['error', 'pending', null, false],
    ['unstable', 'approved', null, false],
  ] as const)('a %s story, %s by %s, is reviewable: %s', (state, review, reviewedBy, expected) => {
    expect(isReviewable({ ...counted(state, review), reviewedBy })).toBe(expected);
  });
});

describe('quarantined stories', () => {
  const all = [changedPending, changedDenied, changedApproved, newPending, errored, unstable];

  it('are counted apart, so that they do not hold the check back', () => {
    const tally = tallySnapshots(all, () => true);

    expect(tally).toEqual({
      ...emptyTally,
      counts: { ...emptyTally.counts, changed: 1, unstable: 1, quarantined: 4 },
    });
    expect(buildStatusFromTally(tally).status).toBe('accepted');
  });

  it('are set aside only when they would hold the check back', () => {
    const quarantine = {
      reason: 'flaky',
      by: { login: 'octocat', avatarUrl: 'https://avatars.test/octocat' },
      at: '2026-01-01T00:00:00.000Z',
    };
    const setAside = all.filter((snapshot) => isSetAside({ ...snapshot, quarantine }));

    expect(setAside).toEqual([changedPending, changedDenied, newPending, errored]);
    expect(all.some((snapshot) => isSetAside(snapshot))).toBe(false);
  });

  it('leave the other stories to decide the status', () => {
    const tally = tallySnapshots([errored, changedPending], (s) => s.state === 'error');

    expect(buildStatusFromTally(tally)).toMatchObject({ status: 'pending', errorCount: 0 });
  });

  it('make a count wrong when another one is released, though there are as many', () => {
    const snapshots = [errored, changedPending];
    const none = tallySnapshots(snapshots);
    const error = tallySnapshots(snapshots, (s) => s.state === 'error');
    const change = tallySnapshots(snapshots, (s) => s.state === 'changed');

    expect(isCountedRight(error, error)).toBe(true);
    expect(isCountedRight(error, change)).toBe(false);
    expect(isCountedRight(none, change)).toBe(false);
    expect(isCountedRight(error, none)).toBe(false);
    // Nothing that a quarantine did, such as a build counted by an older version.
    expect(isCountedRight(emptyTally, none)).toBe(true);
  });
});

describe('sumTallies', () => {
  it('adds up as if the builds were one', () => {
    const one = [unchanged, changedPending];
    const two = [changedDenied, removed, unchanged];

    expect(sumTallies([tallySnapshots(one), tallySnapshots(two)])).toEqual(
      tallySnapshots([...one, ...two]),
    );
    expect(sumTallies([])).toEqual(emptyTally);
  });
});
