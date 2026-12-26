import { abandonedBefore } from './build-lifetime.ts';
import { syncCheckRun } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';

/**
 * How many builds one run closes. They are rare; more only follow an outage. Each costs a request to
 * GitHub, of which a Worker on the free plan may make 50.
 */
const closedPerRun = 20;

/** After a day nobody waits for the check, and a red one on an old commit would only confuse. */
const checkMattersForMs = 24 * 3_600_000;

/**
 * Fail the builds whose results never came, oldest first, and say so in their checks, which would
 * otherwise stay on "Capturing" (ADR 0060). A check GitHub cannot be told of stays due, like that of a
 * review. Answers how many builds there were.
 */
export async function failAbandonedBuilds(
  deps: Pick<ServiceDeps, 'builds' | 'clock' | 'config' | 'github' | 'log' | 'projects'>,
): Promise<number> {
  const now = deps.clock.now();
  const builds = await deps.builds.abandon(abandonedBefore(now), now, closedPerRun);
  for (const build of builds) {
    if (now.getTime() - Date.parse(build.createdAt) > checkMattersForMs) continue;
    const project = await deps.projects.findById(build.projectId);
    if (project !== null) await syncCheckRun(deps, project, build);
  }
  return builds.length;
}
