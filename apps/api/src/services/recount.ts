import { isCountedRight, tallySnapshots, type Quarantine } from '@targus/core';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { bestEffort, syncCheckRun } from './check-run.ts';
import { announceRecount, type AnnounceDeps } from './announce.ts';
import { commitDecision, type Committed } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { isIn, quarantineOf } from './quarantine.ts';

// A build stores how many of its stories hold its check back. That changes without a review when one
// of them is quarantined or released (ADR 0061).

type RecountDeps = Pick<ServiceDeps, 'builds' | 'clock' | 'quarantine'>;

/** Count the stories of `build` again, by a decision on none of them. */
function countAgain(deps: RecountDeps, project: Project, build: BuildRecord): Promise<Committed> {
  return commitDecision(deps, project, build, () => [], {
    review: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    approvals: () => ({ record: [], withdraw: [] }),
  });
}

/** Count the stories of `build` again, and tell who follows it; the caller sends the check. */
export async function recount(
  deps: RecountDeps & AnnounceDeps,
  project: Project,
  build: BuildRecord,
): Promise<BuildRecord> {
  const counted = await countAgain(deps, project, build);
  await announceRecount(deps, project, counted);
  return counted.build;
}

/**
 * Count a build that was just stored again if the quarantine is no longer what it was `counted` with.
 * Whoever changed it could not see the results yet, and the results did not see that change.
 */
export async function recountIfStale(
  deps: RecountDeps,
  project: Project,
  build: BuildRecord,
  counted: ReadonlyMap<string, Quarantine>,
): Promise<BuildRecord> {
  const now = await quarantineOf(deps, build);
  const isSame = now.size === counted.size && [...now.keys()].every((key) => counted.has(key));
  // The caller tells of the results.
  return isSame ? build : (await countAgain(deps, project, build)).build;
}

/**
 * Count a build again if it was not counted with the stories that are `quarantined` now. A quarantine
 * reaches a few builds at once and the others here, when somebody opens them. Best effort: whoever
 * reads the build gets it all the same, and does not wait for GitHub.
 */
export async function recountIfWrong(
  deps: AnnounceDeps & Pick<ServiceDeps, 'defer' | 'github'>,
  project: Project,
  build: BuildRecord,
  snapshots: readonly SnapshotRecord[],
  quarantined: ReadonlyMap<string, Quarantine>,
): Promise<void> {
  if (isCountedRight(build.tally, tallySnapshots(snapshots, isIn(quarantined)))) return;
  const counted = await bestEffort(deps, 'quarantine_not_applied', () =>
    recount(deps, project, build),
  );
  if (counted !== null) deps.defer(() => syncCheckRun(deps, project, counted));
}
