import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { bestEffort, syncCheckRun } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';
import { applyOwedReviews, type OwedDeps } from './owed-reviews.ts';

// Telling GitHub what it could not be told before: when somebody opens the build, or decides on it
// again, and from time to time for the builds nobody opens (ADR 0059).

type RepairDeps = OwedDeps & Pick<ServiceDeps, 'github' | 'projects'>;

/** A check due for less than this is most likely being sent by the request that changed it. */
const inFlightMs = 5_000;
/** Checks sent by one run of `sendDueChecks`, and how old a build may be that it still looks after. */
const maxChecksPerRun = 20;
const maxBuildAgeMs = 14 * 24 * 60 * 60_000;

/**
 * Send a check that is due. It may be due because a review of an earlier build has yet to reach this one
 * (`applyOwedReviews`). When that fails, the check of the build as it was stays due.
 */
async function sendDueCheck(deps: RepairDeps, project: Project, build: BuildRecord): Promise<void> {
  const reviewed = await bestEffort(deps, 'review_not_passed_on', () =>
    applyOwedReviews(deps, project, build),
  );
  if (reviewed !== null) await syncCheckRun(deps, project, reviewed);
}

/** `build` as it is once its check was sent again, if that was due. A failure leaves it due. */
export async function repairCheck(
  deps: RepairDeps,
  project: Project,
  build: BuildRecord,
): Promise<BuildRecord> {
  if (build.checkDueAt === null) return build;
  const age = deps.clock.now().getTime() - new Date(build.checkDueAt).getTime();
  if (age < inFlightMs) return build;
  await sendDueCheck(deps, project, build);
  return (await deps.builds.findAnyById(build.id)) ?? build;
}

/** Send the due check of a build nobody has opened, or forget it when its project is gone. */
async function sendDueCheckOf(deps: RepairDeps, build: BuildRecord): Promise<void> {
  const project = await deps.projects.findById(build.projectId);
  if (project !== null) await sendDueCheck(deps, project, build);
  // Nobody waits for the check of a deleted project, and it must not hold up the others.
  else if (build.checkDueAt !== null) await deps.builds.clearCheckDue(build.id, build.checkDueAt);
}

/** Send the checks that have been due the longest, for a timer to call. Answers how many were due. */
export async function sendDueChecks(deps: RepairDeps): Promise<number> {
  const now = deps.clock.now().getTime();
  const due = await deps.builds.listDueChecks(
    new Date(now - inFlightMs),
    new Date(now - maxBuildAgeMs),
    maxChecksPerRun,
  );
  for (const build of due) {
    await bestEffort(deps, 'due_check_failed', () => sendDueCheckOf(deps, build));
  }
  return due.length;
}
