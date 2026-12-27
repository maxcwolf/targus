import {
  emptyTally,
  type Build,
  type BuildWithSummary,
  type Snapshot,
  type SnapshotCounts,
} from '@targus/core/browser';
import { describe, expect, it } from 'vitest';

import { fixture, prBuild } from '../../test/fixtures.ts';
import { summaryLine } from './summary.ts';

function line(
  summary: Partial<BuildWithSummary['summary']>,
  counts: Partial<SnapshotCounts> = {},
  build: Partial<Build> = {},
  snapshots: readonly Snapshot[] = [],
): string {
  const item = {
    build: { ...prBuild, ...build },
    summary: {
      status: 'pending',
      conclusion: null,
      pendingCount: 0,
      deniedCount: 0,
      errorCount: 0,
      ...summary,
    },
    counts: { ...emptyTally.counts, ...counts },
  } as const;
  const { links, text } = summaryLine(item, snapshots);
  const linked = links.map((link) => `${link.text} (${link.filter})`).join(', ');
  return [linked || '-', text].join(' | ');
}

describe('summaryLine', () => {
  it('describes every build status', () => {
    expect(line({ status: 'in_progress' })).toMatch(/^- \| Capture in progress/);
    expect(line({ pendingCount: 1 })).toBe('- | 1 change awaiting review');
    expect(line({ status: 'denied', deniedCount: 2 })).toBe('2 changes denied (denied) | ');
    expect(line({ status: 'denied', deniedCount: 1, pendingCount: 3 })).toBe(
      '1 change denied (denied) | 3 changes awaiting review',
    );
    expect(line({ status: 'accepted' })).toBe('- | All changes approved');
    expect(line({ status: 'passed' })).toBe('- | No visual changes');
  });

  it('says what is left to review in a failed build too', () => {
    expect(line({ status: 'failed', errorCount: 2 })).toBe(
      '2 snapshots failed to render (error) | ',
    );
    expect(line({ status: 'failed', errorCount: 1, deniedCount: 1, pendingCount: 8 })).toBe(
      '1 snapshot failed to render (error), 1 change denied (denied) | 8 changes awaiting review',
    );
  });

  it('mentions the stories that are gone, were left out or do not count', () => {
    expect(line({ status: 'passed' }, { removed: 2, skipped: 40, quarantined: 1 })).toBe(
      '- | Nothing to review, 2 removed, 40 skipped, 1 quarantined snapshot',
    );
  });

  it('tells the changes that wait from the removals that do', () => {
    const removed = { ...fixture('snap-removed'), review: 'pending' } as const;
    const pending = [removed, { ...removed, id: 'gone-too' }, fixture('snap-new')];
    expect(line({ pendingCount: 3 }, { new: 1, removed: 2 }, {}, pending)).toBe(
      '- | 1 change and 2 removed snapshots awaiting review',
    );
    const denied = [{ ...removed, review: 'denied' } as const];
    expect(line({ status: 'denied', deniedCount: 1 }, { removed: 1 }, {}, denied)).toBe(
      '1 removed snapshot denied (denied) | ',
    );
  });

  it('knows a first build and a run that died', () => {
    const first = { firstBuild: true };
    expect(line({ status: 'accepted' }, { new: 12 }, first)).toBe(
      '- | First build: 12 snapshots are now the baseline',
    );
    expect(line({ status: 'accepted' }, { new: 1 }, first)).toBe(
      '- | First build: 1 snapshot is now the baseline',
    );
    expect(line({ status: 'failed' }, {}, { abandonedAt: '2026-11-02T12:00:00Z' })).toBe(
      '- | The run did not finish',
    );
  });
});
