import type { SnapshotTally } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newBuild, tallyOf } from '../../test/support/fixtures.ts';
import type { BuildRecord } from '../ports/build-repository.ts';
import { buildToOpen, checkState } from './check-state.ts';

function build(tally: SnapshotTally, overrides: Partial<BuildRecord> = {}): BuildRecord {
  const compared = newBuild('b1', 'project', { baselineBuildId: 'b0', status: 'passed' });
  const documents = { storiesHash: null, modulesHash: null };
  const stored = { number: 1, ...documents, unaffectedCount: 0, checkDueAt: null };
  return { ...compared, ...stored, tally, ...overrides };
}

const pending = (counts: Partial<SnapshotTally['counts']>, pendingCount: number) =>
  tallyOf(counts, { pendingCount });
const denied = (deniedCount: number) => tallyOf({ changed: deniedCount }, { deniedCount });

const noBaseline = { baselineBuildId: null };
const first = { ...noBaseline, firstBuild: true };

/** The text of a check, its conclusion (null while it waits), and the build it is about. */
/** What the server makes of a run that never sent its results. */
const died = { status: 'failed', abandonedAt: '2026-01-01T02:00:00.000Z' } as const;

const texts: readonly [string, string | null, BuildRecord][] = [
  ['1 change awaiting review', null, build(pending({ changed: 1 }, 1))],
  ['3 changes awaiting review', null, build(pending({ changed: 2, new: 1 }, 3))],
  ['No visual changes', 'success', build(tallyOf({ unchanged: 4, unstable: 1 }))],
  // Left out by its own `skip` parameter, which is how the project wants it: nothing to mention.
  ['No visual changes', 'success', build(tallyOf({ unchanged: 4, skipped: 2 }))],
  // Left out by --only-changed: a success all the same, but the text does not claim a look.
  [
    'No visual changes, 2 not affected',
    'success',
    build(tallyOf({ unchanged: 4, skipped: 3 }), { unaffectedCount: 2 }),
  ],
  ['All visual changes approved', 'success', build(tallyOf({ changed: 1 }))],
  ['2 changes denied', 'failure', build(denied(2))],
  ['1 snapshot failed to render', 'failure', build(tallyOf({ error: 1, changed: 1 }))],
  ['2 snapshots failed to render', 'failure', build(tallyOf({ error: 2 }))],
  // B6: a removal needs no review, so the text is the only place the check mentions it.
  ['No visual changes, 2 removed', 'success', build(tallyOf({ unchanged: 9, removed: 2 }))],
  ['1 change awaiting review, 2 removed', null, build(pending({ changed: 1, removed: 2 }, 1))],
  // Unless most stories are gone: then it is what the check waits for, and what was approved.
  ['8 removed snapshots awaiting review', null, build(pending({ removed: 8 }, 8))],
  ['3 removed snapshots awaiting review, 8 removed', null, build(pending({ removed: 8 }, 3))],
  ['9 changes awaiting review, 8 removed', null, build(pending({ removed: 8, new: 1 }, 9))],
  [
    '1 snapshot failed to render, 8 removed',
    'failure',
    build(tallyOf({ removed: 8, error: 1 }, { pendingCount: 8, removalsToConfirm: 8 })),
  ],
  [
    'All visual changes approved, 8 removed',
    'success',
    build(tallyOf({ removed: 8 }, { removalsToConfirm: 8 })),
  ],
  // B5: a build of some stories, made with --filter or --limit.
  [
    'No visual changes, partial build',
    'success',
    build(tallyOf({ unchanged: 1, skipped: 9 }), { partial: true }),
  ],
  // Quarantined stories do not decide the check either.
  ['Nothing to review, 1 quarantined', 'success', build(tallyOf({ quarantined: 1 }))],
  [
    'All visual changes approved, 1 removed, 3 quarantined',
    'success',
    build(tallyOf({ changed: 1, removed: 1, quarantined: 3 })),
  ],
  // B3: the first build of the default branch, and a pull request that is compared with nothing.
  [
    'First build: 300 snapshots are now the baseline',
    'success',
    build(tallyOf({ new: 300 }), first),
  ],
  ['First build: 1 snapshot is now the baseline', 'success', build(tallyOf({ new: 1 }), first)],
  ['1 snapshot failed to render', 'failure', build(tallyOf({ new: 5, error: 1 }), first)],
  [
    'No baseline yet: 300 new snapshots awaiting review',
    null,
    build(pending({ new: 300 }, 300), noBaseline),
  ],
  [
    'No baseline yet: 1 new snapshot awaiting review',
    null,
    build(pending({ new: 1 }, 1), noBaseline),
  ],
];

describe('checkState of a build without results', () => {
  it('waits while any device is still capturing', () => {
    const capturing = build(tallyOf({}), { status: 'in_progress' });

    expect(checkState([build(denied(1)), capturing])).toEqual({
      status: 'in_progress',
      summary: 'Capturing',
    });
  });

  it('fails when the run of any device died', () => {
    expect(checkState([build(pending({ changed: 1 }, 1)), build(tallyOf({}), died)])).toEqual({
      status: 'completed',
      conclusion: 'failure',
      summary: 'The run did not finish',
    });
  });
});

describe('checkState', () => {
  it.each(texts)('says "%s"', (summary, conclusion, record) => {
    expect(checkState([record])).toEqual(
      conclusion === null
        ? { status: 'in_progress', summary }
        : { status: 'completed', conclusion, summary },
    );
  });

  it('adds up what the devices of one commit say', () => {
    const phone = build(pending({ changed: 2, removed: 1 }, 2));
    const tablet = build(pending({ new: 1, unchanged: 3, quarantined: 1 }, 1));

    expect(checkState([phone, tablet])).toEqual({
      status: 'in_progress',
      summary: '3 changes awaiting review, 1 removed, 1 quarantined',
    });
    expect(checkState([phone, build(denied(1))])).toMatchObject({ conclusion: 'failure' });
  });

  it('fits in the description of a commit status, which has 140 characters', () => {
    const many = 1_000_000;
    const counts = { new: many, removed: many, quarantined: many };
    const left = { unaffectedCount: many };

    for (const record of [
      build(pending(counts, many), { ...noBaseline, ...left, partial: true }),
      build(tallyOf(counts), { ...first, ...left }),
      build(tallyOf({ ...counts, error: many }), left),
    ]) {
      expect(checkState([record]).summary.length).toBeLessThanOrEqual(140);
    }
  });
});

describe('buildToOpen', () => {
  const passed = build(tallyOf({}), { id: 'passed', number: 4 });
  const waiting = build(pending({ new: 1 }, 1), { id: 'waiting', number: 3 });
  const refused = build(denied(1), { id: 'refused', number: 2 });
  const broken = build(tallyOf({ error: 1 }), { id: 'broken', number: 1 });

  const capturing = build(tallyOf({}), { id: 'capturing', number: 1, status: 'in_progress' });
  const dead = build(tallyOf({}), { id: 'dead', number: 1, ...died });

  it.each<[string, BuildRecord[]]>([
    ['capturing', [passed, waiting, refused, broken, capturing]],
    ['dead', [passed, waiting, refused, dead]],
    ['broken', [passed, waiting, refused, broken]],
    ['refused', [passed, waiting, refused]],
    ['waiting', [passed, waiting]],
    ['passed', [passed]],
  ])('is the one that holds the check back: %s', (id, builds) => {
    expect(buildToOpen(builds)?.id).toBe(id);
  });

  it('is the newest of builds that say the same', () => {
    expect(buildToOpen([passed, { ...passed, id: 'older', number: 1 }])?.id).toBe('passed');
  });
});
