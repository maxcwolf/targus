import { createMiddleware } from 'hono/factory';

import type { AppEnv } from '../app-env.ts';
import type { AppDeps } from '../composition.ts';
import { JobLog } from '../logging/job-log.ts';
import { deliverProjectNotifications } from '../services/deliver-notifications.ts';
import { bindServices } from '../services/index.ts';
import type { Observability } from './request-log.ts';

/**
 * Send the messages a request left for `projectId`. The request's line has been written by then, so
 * what goes wrong gets a line of its own; a delivery that went well needs none.
 */
async function deliverFor(
  deps: AppDeps,
  { clock, logger }: Observability,
  requestId: string,
  projectId: string,
): Promise<void> {
  const log = new JobLog('deliver-notifications', clock.now(), requestId);
  const write = (outcome: Parameters<JobLog['entry']>[0]) => {
    const entry = log.entry(outcome, clock.now());
    if (entry.level !== 'info') logger.write(entry);
  };
  try {
    write({ counts: { messages: await deliverProjectNotifications({ ...deps, log }, projectId) } });
  } catch (error) {
    write({ error });
  }
}

/**
 * Binds the services to each request's log, and once the request is answered sends the messages it
 * left (ADR 0063). Not before: a request can change one build several times, and only how it ended
 * is news.
 */
export function requestServices(deps: AppDeps, observe: Observability) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const { log } = c.var;
    const projectIds = new Set<string>();
    const deliverSoon = (projectId: string) => {
      projectIds.add(projectId);
    };
    c.set('services', bindServices({ ...deps, log, deliverSoon }));
    await next();
    for (const projectId of projectIds) {
      deps.defer(() => deliverFor(deps, observe, log.requestId, projectId));
    }
  });
}
