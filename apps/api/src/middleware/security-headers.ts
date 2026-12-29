import { createMiddleware } from 'hono/factory';

import type { AppEnv } from '../app-env.ts';

/**
 * The headers of every API answer: no guessing of content types, and nothing kept by a cache
 * unless the route said how long. An answer can hold a new project token. The pages of the review
 * UI are static assets that never reach this app; theirs are in `apps/web/public/_headers`.
 */
export const securityHeaders = createMiddleware<AppEnv>(async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
});
