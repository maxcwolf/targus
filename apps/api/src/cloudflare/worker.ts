import type { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { createApp } from '../app.ts';
import { systemObservability } from '../composition.ts';
import { runJobs, type JobName } from '../jobs.ts';
import type { Bindings } from './bindings.ts';
import { createWorkerDeps } from './worker-deps.ts';

// Worker entry point (ADR 0023). Only /api/* reaches this code (wrangler.jsonc
// `run_worker_first`); every other path is served from the built web app in apps/web/dist. Cron Triggers call `scheduled`.

const apps = new WeakMap<Bindings, Hono<AppEnv>>();

/** The app for this `env`, built (config validated, adapters created) once per isolate. */
export function appFor(env: Bindings): Hono<AppEnv> {
  const app = apps.get(env) ?? createApp(createWorkerDeps(env));
  apps.set(env, app);
  return app;
}

/** The trigger of wrangler.jsonc that only looks after builds and their checks. */
const everyHour = '17 * * * *';

/** The trigger that only sends the messages that could not be sent before. */
const everyFiveMinutes = '*/5 * * * *';

/** What a Cron Trigger runs. Any schedule but those two also deletes old data. */
function jobsOf(cron: string): readonly JobName[] {
  if (cron === everyFiveMinutes) return ['notifications'];
  const always = ['abandoned-builds', 'due-checks'] as const;
  return cron === everyHour ? always : [...always, 'retention', 'old-notifications'];
}

export default {
  fetch: (request, env) => appFor(env).fetch(request),
  scheduled: ({ cron }, env) => runJobs(createWorkerDeps(env), systemObservability, jobsOf(cron)),
} satisfies ExportedHandler<Bindings>;
