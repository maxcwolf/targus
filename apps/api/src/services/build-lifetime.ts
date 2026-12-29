import { buildStatusFromTally, type BuildStatusSummary } from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';

// A build waits for its results from when it is opened. The CLI opens it after the capture, so the
// results are minutes away; a run that was cancelled, or lost the network, never sends them
// (ADR 0060).

const hourMs = 3_600_000;

/** How long a build waits for its results before the run counts as dead. */
const waitForResultsMs = 2 * hourMs;

/** Builds opened before this have waited too long at `now`. */
export function abandonedBefore(now: Date): Date {
  return new Date(now.getTime() - waitForResultsMs);
}

/** Whether the build can still take results: it has none, even if the server gave up on it. */
export function awaitsResults({ status, abandonedAt }: BuildRecord): boolean {
  return status === 'in_progress' || abandonedAt !== null;
}

/** The build as a reader should see it now, whether or not the scheduled job has closed it yet. */
export function asSeenAt(build: BuildRecord, now: Date): BuildRecord {
  if (build.status !== 'in_progress') return build;
  const openedAt = new Date(build.createdAt).getTime();
  if (openedAt >= abandonedBefore(now).getTime()) return build;
  const abandonedAt = new Date(openedAt + waitForResultsMs).toISOString();
  return { ...build, status: 'failed', abandonedAt };
}

const nothingToFold = { pendingCount: 0, deniedCount: 0, errorCount: 0 };

/**
 * The summary of a build, from its stored tally. One without results has nothing to fold: it is
 * `in_progress` with no conclusion, or, when its run died, `failed`.
 */
export function summaryOf(build: BuildRecord): BuildStatusSummary {
  if (build.abandonedAt !== null) {
    return { status: 'failed', conclusion: 'failure', ...nothingToFold };
  }
  if (build.status === 'in_progress') {
    return { status: 'in_progress', conclusion: null, ...nothingToFold };
  }
  return buildStatusFromTally(build.tally);
}
