import {
  buildStatusFromTally,
  sumTallies,
  type BuildStatusResult,
  type BuildStatusSummary,
  type CheckRunState,
  type SnapshotTally,
} from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';
import { summaryOf } from './build-lifetime.ts';

// What a commit's check says (plan.md section 5.2), from the newest build each device has of it. It
// counts snapshots, as the build page does: a story has one in each of its variants.

function count(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** Whether all a reviewer can decide are stories that are gone (ADR 0056). */
const isRemovalsOnly = ({ counts }: SnapshotTally): boolean => counts.changed + counts.new === 0;

/** The changes a reviewer still has to decide, and why there are so many when nothing is known. */
function awaitingReview(builds: readonly BuildRecord[], tally: SnapshotTally): string {
  const { pendingCount } = tally;
  if (builds.every((build) => build.baselineBuildId === null)) {
    return `No baseline yet: ${count(pendingCount, 'new snapshot', 'new snapshots')} awaiting review`;
  }
  return isRemovalsOnly(tally)
    ? `${count(pendingCount, 'removed snapshot', 'removed snapshots')} awaiting review`
    : `${count(pendingCount, 'change', 'changes')} awaiting review`;
}

function headline(
  builds: readonly BuildRecord[],
  tally: SnapshotTally,
  { status, deniedCount, errorCount }: BuildStatusResult,
): string {
  const { counts } = tally;
  if (builds.some((build) => build.abandonedAt !== null)) return 'The run did not finish';
  if (status === 'failed') return `${count(errorCount, 'snapshot', 'snapshots')} failed to render`;
  if (status === 'denied') return `${count(deniedCount, 'change', 'changes')} denied`;
  if (status === 'pending') return awaitingReview(builds, tally);
  if (builds.every((build) => build.firstBuild)) {
    return `First build: ${count(counts.new, 'snapshot is', 'snapshots are')} now the baseline`;
  }
  if (status === 'accepted') return 'All visual changes approved';
  return counts.quarantined > 0 ? 'Nothing to review' : 'No visual changes';
}

/** What the text says after its headline, which does not decide the check. */
function asides(
  builds: readonly BuildRecord[],
  tally: SnapshotTally,
  { status }: BuildStatusResult,
): string[] {
  const { removed, quarantined } = tally.counts;
  const unaffected = builds.reduce((sum, build) => sum + build.unaffectedCount, 0);
  // The headline has said it when all that waits is every removed story.
  const isSaid = status === 'pending' && isRemovalsOnly(tally) && tally.pendingCount === removed;
  return [
    ...(removed > 0 && !isSaid ? [`${removed} removed`] : []),
    ...(quarantined > 0 ? [`${quarantined} quarantined`] : []),
    ...(unaffected > 0 ? [`${unaffected} not affected`] : []),
    ...(builds.some((build) => build.partial) ? ['partial build'] : []),
  ];
}

/**
 * The state of the check of `builds`: `in_progress` while one of them has no results yet or a change
 * waits for a reviewer, else completed. A build whose run died fails it. Removed and quarantined
 * stories do not decide it, so the text says how many there are, how many the change could not affect,
 * and whether a filter left stories out, which its success says nothing about.
 */
export function checkState(builds: readonly BuildRecord[]): CheckRunState {
  if (builds.some((build) => build.status === 'in_progress')) {
    return { status: 'in_progress', summary: 'Capturing' };
  }
  const tally = sumTallies(builds.map((build) => build.tally));
  const result = buildStatusFromTally(tally);
  const summary = [headline(builds, tally, result), ...asides(builds, tally, result)].join(', ');
  const hasDied = builds.some((build) => build.abandonedAt !== null);
  const conclusion = hasDied ? 'failure' : result.conclusion;
  return conclusion === null
    ? { status: 'in_progress', summary }
    : { status: 'completed', conclusion, summary };
}

/** From the build the check waits for, through those most in need of somebody, to the least. */
const urgency: readonly BuildStatusSummary['status'][] = [
  'in_progress',
  'failed',
  'denied',
  'pending',
  'accepted',
  'passed',
];

/** The one of `builds`, newest first, that the check links to: the one that holds it back. */
export function buildToOpen(builds: readonly BuildRecord[]): BuildRecord | undefined {
  const rank = (build: BuildRecord) => urgency.indexOf(summaryOf(build).status);
  return [...builds].sort((a, b) => rank(a) - rank(b) || b.number - a.number)[0];
}
