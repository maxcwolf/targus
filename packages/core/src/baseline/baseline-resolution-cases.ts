import { emptyTally, type SnapshotTally } from '../build-status.ts';
import type { Platform } from '../contracts/build.ts';
import type { BaselineCandidate } from './resolve-baseline.ts';

/**
 * One row of the shared baseline-resolution table. `resolveBaseline` is tested against it here,
 * and `apps/api` runs the same rows through `BuildRepository.findBaselineForShas` so the
 * in-memory rule and the SQL query cannot drift apart.
 */
export interface BaselineResolutionCase {
  readonly name: string;
  /** The platform of the build being opened; only candidates of it may be chosen. */
  readonly platform: Platform;
  /** The target of the build being opened; '' when unset. */
  readonly target?: string;
  readonly mergeBaseSha: string | null;
  readonly ancestors: readonly string[];
  readonly candidates: readonly BaselineCandidate[];
  /** Id of the build that must be chosen, or `null` for no baseline. */
  readonly expectedBuildId: string | null;
}

/** A full 40-character sha made of one repeated hex digit, for readable tables. */
const sha = (digit: string): string => digit.repeat(40);

const mergeBase = sha('a');
const parent = sha('b');
const grandparent = sha('c');

function build(
  id: string,
  onSha: string,
  status: BaselineCandidate['status'],
  createdAt: string,
  overrides: Partial<BaselineCandidate> = {},
): BaselineCandidate {
  return {
    id,
    sha: onSha,
    status,
    createdAt,
    platform: 'ios',
    target: '',
    baselineBuildId: null,
    abandonedAt: null,
    prunedAt: null,
    partial: false,
    tally: emptyTally,
    ...overrides,
  };
}

/** A tally of new stories only, some approved and the rest `pending` or `denied`. */
function newStories(approved: number, pending: number, denied = 0): SnapshotTally {
  const counts = { ...emptyTally.counts, new: approved + pending + denied };
  return { ...emptyTally, counts, pendingCount: pending, deniedCount: denied };
}

const compared = { baselineBuildId: 'earlier' };

export const baselineResolutionCases: readonly BaselineResolutionCase[] = [
  {
    name: 'no merge base means no baseline',
    platform: 'ios',
    mergeBaseSha: null,
    ancestors: [parent],
    candidates: [build('b1', parent, 'passed', '2026-11-01T00:00:00.000Z')],
    expectedBuildId: null,
  },
  {
    name: 'no candidates means no baseline',
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [parent],
    candidates: [],
    expectedBuildId: null,
  },
  {
    name: 'a signed-off build on the merge base wins over an ancestor',
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [parent],
    candidates: [
      build('b1', parent, 'passed', '2026-11-03T00:00:00.000Z'),
      build('b2', mergeBase, 'accepted', '2026-11-01T00:00:00.000Z'),
    ],
    expectedBuildId: 'b2',
  },
  {
    name: 'the most recent signed-off build on the sha wins',
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [],
    candidates: [
      build('b1', mergeBase, 'passed', '2026-11-01T00:00:00.000Z'),
      build('b2', mergeBase, 'accepted', '2026-11-02T00:00:00.000Z'),
      build('b3', mergeBase, 'pending', '2026-11-03T00:00:00.000Z'),
    ],
    expectedBuildId: 'b2',
  },
  {
    name: 'equal createdAt is broken by the greater id',
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [],
    candidates: [
      build('b2', mergeBase, 'passed', '2026-11-01T00:00:00.000Z'),
      build('b1', mergeBase, 'passed', '2026-11-01T00:00:00.000Z'),
    ],
    expectedBuildId: 'b2',
  },
  {
    name: 'builds with nothing accepted fall back to the nearest ancestor with a baseline',
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [parent, grandparent],
    candidates: [
      build('b1', mergeBase, 'denied', '2026-11-04T00:00:00.000Z'),
      build('b2', mergeBase, 'failed', '2026-11-04T00:00:00.000Z'),
      build('b3', mergeBase, 'in_progress', '2026-11-04T00:00:00.000Z'),
      build('b4', grandparent, 'passed', '2026-11-02T00:00:00.000Z'),
      build('b5', parent, 'accepted', '2026-11-01T00:00:00.000Z'),
    ],
    expectedBuildId: 'b5',
  },
  {
    name: 'builds on shas outside the order are ignored',
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [parent],
    candidates: [build('b1', sha('d'), 'passed', '2026-11-04T00:00:00.000Z')],
    expectedBuildId: null,
  },
  {
    name: 'a web build takes the web build on the sha, not a newer ios one',
    platform: 'web',
    mergeBaseSha: mergeBase,
    ancestors: [],
    candidates: [
      build('b1', mergeBase, 'passed', '2026-11-01T00:00:00.000Z', { platform: 'web' }),
      build('b2', mergeBase, 'accepted', '2026-11-02T00:00:00.000Z'),
    ],
    expectedBuildId: 'b1',
  },
  {
    name: 'builds of another platform on the merge base fall back to an ancestor of the platform',
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [parent],
    candidates: [
      build('b1', mergeBase, 'passed', '2026-11-02T00:00:00.000Z', { platform: 'web' }),
      build('b2', mergeBase, 'accepted', '2026-11-02T00:00:00.000Z', { platform: 'android' }),
      build('b3', parent, 'passed', '2026-11-01T00:00:00.000Z'),
    ],
    expectedBuildId: 'b3',
  },
  {
    name: 'no build of the platform means no baseline',
    platform: 'android',
    mergeBaseSha: mergeBase,
    ancestors: [parent],
    candidates: [
      build('b1', mergeBase, 'passed', '2026-11-01T00:00:00.000Z'),
      build('b2', parent, 'accepted', '2026-11-01T00:00:00.000Z', { platform: 'web' }),
    ],
    expectedBuildId: null,
  },
  ...storyByStoryCases(),
  ...commitCases(),
  ...targetCases(),
];

/** A build that is not signed off is a baseline once something in it is accepted (ADR 0056). */
function storyByStoryCases(): BaselineResolutionCase[] {
  const now = '2026-11-02T00:00:00.000Z';
  const older = build('old', parent, 'passed', '2026-11-01T00:00:00.000Z');
  const onMergeBase = (
    name: string,
    candidate: BaselineCandidate,
    expectedBuildId: string,
  ): BaselineResolutionCase => ({
    name,
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [parent],
    candidates: [older, candidate],
    expectedBuildId,
  });
  return [
    ...(['failed', 'denied', 'pending'] as const).map((status) =>
      onMergeBase(
        `a ${status} build that was compared with a baseline is one itself`,
        build('b1', mergeBase, status, now, compared),
        'b1',
      ),
    ),
    onMergeBase(
      'a failed first build is a baseline once one of its new stories is approved',
      build('b1', mergeBase, 'failed', now, { tally: newStories(1, 2) }),
      'b1',
    ),
    onMergeBase(
      'a build whose new stories are all pending or denied hides no older baseline',
      build('b1', mergeBase, 'denied', now, { tally: newStories(0, 3, 1) }),
      'old',
    ),
    onMergeBase(
      'a build still waiting for its results is not a baseline',
      build('b1', mergeBase, 'in_progress', now, compared),
      'old',
    ),
    onMergeBase(
      'a build whose run never finished is not a baseline',
      build('b1', mergeBase, 'failed', now, { ...compared, abandonedAt: now }),
      'old',
    ),
    onMergeBase(
      'a build whose unchanged stories were deleted is not a baseline',
      build('b1', mergeBase, 'passed', now, { ...compared, prunedAt: now }),
      'old',
    ),
  ];
}

/** Two builds of the merge base, the later one worse. */
function commitCases(): BaselineResolutionCase[] {
  const earlier = '2026-11-01T00:00:00.000Z';
  const later = '2026-11-02T00:00:00.000Z';
  const between = (
    name: string,
    first: BaselineCandidate,
    second: BaselineCandidate,
  ): BaselineResolutionCase => ({
    name,
    platform: 'ios',
    mergeBaseSha: mergeBase,
    ancestors: [],
    candidates: [first, second],
    expectedBuildId: first.id,
  });
  return [
    between(
      'a signed-off build of a commit wins over a later one that failed',
      build('b1', mergeBase, 'accepted', earlier, compared),
      build('b2', mergeBase, 'failed', later, compared),
    ),
    between(
      'a whole build of a commit wins over a later partial one, signed off or not',
      build('b1', mergeBase, 'failed', earlier, compared),
      build('b2', mergeBase, 'passed', later, { ...compared, partial: true }),
    ),
  ];
}

function targetCases(): BaselineResolutionCase[] {
  const candidates = [
    build('b1', mergeBase, 'passed', '2026-11-02T00:00:00.000Z'),
    build('b2', parent, 'passed', '2026-11-01T00:00:00.000Z', { target: 'dark' }),
  ];
  const at = { platform: 'ios', mergeBaseSha: mergeBase, ancestors: [parent], candidates } as const;
  return [
    {
      name: 'a build takes the baseline of its own target',
      ...at,
      target: 'dark',
      expectedBuildId: 'b2',
    },
    {
      name: 'a build without a target takes no baseline of a named one',
      ...at,
      expectedBuildId: 'b1',
    },
    {
      name: 'a target without a build has no baseline',
      ...at,
      target: 'ipad',
      expectedBuildId: null,
    },
  ];
}
