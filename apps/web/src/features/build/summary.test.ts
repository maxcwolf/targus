import {
  emptyTally,
  type Build,
  type BuildWithSummary,
  type SnapshotCounts,
} from '@targus/core/browser';
import { describe, expect, it } from 'vitest';

import { prBuild } from '../../test/fixtures.ts';
import { summaryLine } from './summary.ts';

function line(
  summary: Partial<BuildWithSummary['summary']>,
  counts: Partial<SnapshotCounts> = {},
  build: Partial<Build> = {},
): string {
  const { errors, text } = summaryLine({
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
  });
  return [errors ?? '-', text].join(' | ');
}

describe('summaryLine', () => {
  it('describes every build status', () => {
    expect(line({ status: 'in_progress' })).toMatch(/^- \| Capture in progress/);
    expect(line({ pendingCount: 1 })).toBe('- | 1 change awaiting review');
    expect(line({ status: 'denied', deniedCount: 2 })).toBe('- | 2 changes denied');
    expect(line({ status: 'denied', deniedCount: 1, pendingCount: 3 })).toBe(
      '- | 1 change denied, 3 changes awaiting review',
    );
    expect(line({ status: 'accepted' })).toBe('- | All changes approved');
    expect(line({ status: 'passed' })).toBe('- | No visual changes');
  });

  it('says what is left to review in a failed build too', () => {
    expect(line({ status: 'failed', errorCount: 2 })).toBe('2 stories failed to render | ');
    expect(line({ status: 'failed', errorCount: 1, deniedCount: 1, pendingCount: 8 })).toBe(
      '1 story failed to render | 1 change denied, 8 changes awaiting review',
    );
  });

  it('mentions the stories that are gone, were left out or do not count', () => {
    expect(line({ status: 'passed' }, { removed: 2, skipped: 40, quarantined: 1 })).toBe(
      '- | No visual changes, 2 removed, 40 skipped, 1 quarantined',
    );
  });

  it('knows a first build and a run that died', () => {
    const first = { firstBuild: true };
    expect(line({ status: 'accepted' }, { new: 12 }, first)).toBe(
      '- | First build: 12 stories are now the baseline',
    );
    expect(line({ status: 'accepted' }, { new: 1 }, first)).toBe(
      '- | First build: 1 story is now the baseline',
    );
    expect(line({ status: 'failed' }, {}, { abandonedAt: '2026-11-02T12:00:00Z' })).toBe(
      '- | The run did not finish',
    );
  });
});
