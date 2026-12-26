import { abandonedBefore } from './build-lifetime.ts';
import { announceUnfinished, type AnnounceDeps } from './announce.ts';
import { syncCheckRun } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';

/**
 * How many builds one run closes. They are rare; more only follow an outage. Each costs a request to
 * GitHub, of which a Worker on the free plan may make 50.
 */
const closedPerRun = 20;

/** After a day nobody waits for the build: a message would be about nothing, and a red one on an old commit would only confuse. */
const checkMattersForMs = 24 * 3_600_000;

/**
 * Fail the builds whose results never came, oldest first, and tell whoever asked to be told (ADR
 * 0063). Their checks say so too, which would otherwise stay on "Capturing" (ADR 0060). A check
 * GitHub cannot be told of stays due, like that of a review. Answers how many builds there were.
 */
export async function failAbandonedBuilds(
  deps: AnnounceDeps & Pick<ServiceDeps, 'github' | 'projects'>,
): Promise<number> {
  const now = deps.clock.now();
  const builds = await deps.builds.abandon(abandonedBefore(now), now, closedPerRun);
  for (const build of builds) {
    if (now.getTime() - Date.parse(build.createdAt) > checkMattersForMs) continue;
    const project = await deps.projects.findById(build.projectId);
    if (project === null) continue;
    await announceUnfinished(deps, project, build);
    await syncCheckRun(deps, project, build);
  }
  return builds.length;
}
