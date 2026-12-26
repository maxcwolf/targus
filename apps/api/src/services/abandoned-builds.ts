import type { BuildRecord } from '../ports/build-repository.ts';
import { abandonedBefore } from './build-lifetime.ts';
import { announceUnfinished, type AnnounceDeps } from './announce.ts';
import { bestEffort, syncCheckRun } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';

/**
 * How many builds one run closes. They are rare; more only follow an outage. Each costs a request to
 * GitHub, of which a Worker on the free plan may make 50.
 */
const closedPerRun = 20;

/** After a day nobody waits for the build: a red check on an old commit would only confuse. */
const newsForMs = 24 * 3_600_000;

type AbandonDeps = AnnounceDeps & Pick<ServiceDeps, 'github' | 'projects'>;

/** Tell of a build that was just failed, or take its check off the due ones if nobody waits for it. */
async function tellOf(deps: AbandonDeps, build: BuildRecord, now: Date): Promise<void> {
  const age = now.getTime() - Date.parse(build.createdAt);
  const project = age > newsForMs ? null : await deps.projects.findById(build.projectId);
  if (project === null) {
    await deps.builds.clearCheckDue(build.id, now.toISOString());
    return;
  }
  await announceUnfinished(deps, project, build);
  await syncCheckRun(deps, project, build);
}

/**
 * Fail the builds whose results never came, oldest first, and tell whoever asked to be told (ADR
 * 0063). Their checks say so too, which would otherwise stay on "Capturing" (ADR 0060): they are due
 * from the moment the builds are failed, so one that is not sent here is sent later, like that of a
 * review. Answers how many builds there were.
 */
export async function failAbandonedBuilds(deps: AbandonDeps): Promise<number> {
  const now = deps.clock.now();
  const builds = await deps.builds.abandon(abandonedBefore(now), now, closedPerRun);
  for (const build of builds) {
    await bestEffort(deps, 'abandoned_build_not_told', () => tellOf(deps, build, now));
  }
  return builds.length;
}
