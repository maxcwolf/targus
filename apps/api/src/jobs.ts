import { JobLog } from './logging/job-log.ts';
import type { Observability } from './middleware/request-log.ts';
import { sendDueChecks } from './services/check-repair.ts';
import { failAbandonedBuilds } from './services/abandoned-builds.ts';
import {
  deliverDueNotifications,
  forgetOldNotifications,
} from './services/deliver-notifications.ts';
import type { ServiceDeps } from './services/deps.ts';
import { deleteOldData } from './services/retention.service.ts';

// The work no request asks for (ADR 0060). A host runs it on a schedule: the Worker's Cron Triggers,
// or a timer or a second command in a container.

const jobs = {
  'abandoned-builds': async (deps: ServiceDeps) => ({ builds: await failAbandonedBuilds(deps) }),
  'due-checks': async (deps: ServiceDeps) => ({ checks: await sendDueChecks(deps) }),
  notifications: async (deps: ServiceDeps) => ({ messages: await deliverDueNotifications(deps) }),
  'old-notifications': async (deps: ServiceDeps) => ({
    forgotten: await forgetOldNotifications(deps),
  }),
  retention: async (deps: ServiceDeps) => ({ ...(await deleteOldData(deps)) }),
} satisfies Record<string, (deps: ServiceDeps) => Promise<Record<string, number>>>;

export type JobName = keyof typeof jobs;

/** What a job leaves to send goes out with the next run of `notifications`. */
const deliverSoon = (): void => undefined;

/**
 * Run the jobs in order, each with a line in the log. One that fails does not keep the next from
 * running; the whole then fails, so that the host shows it.
 */
export async function runJobs(
  deps: Omit<ServiceDeps, 'log' | 'deliverSoon'>,
  { clock, logger }: Pick<Observability, 'clock' | 'logger'>,
  names: readonly JobName[],
): Promise<void> {
  const failed: JobName[] = [];
  for (const name of names) {
    const log = new JobLog(name, clock.now());
    try {
      const counts = await jobs[name]({ ...deps, log, deliverSoon });
      logger.write(log.entry({ counts }, clock.now()));
    } catch (error) {
      failed.push(name);
      logger.write(log.entry({ error }, clock.now()));
    }
  }
  if (failed.length > 0) throw new Error(`failed: ${failed.join(', ')}`);
}
