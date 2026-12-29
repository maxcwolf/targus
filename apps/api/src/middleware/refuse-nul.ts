import { TargusError } from '@targus/core';
import { createMiddleware } from 'hono/factory';

import type { AppEnv } from '../app-env.ts';

/**
 * No id or name has a NUL character, and Postgres fails on a query with one, where D1 finds nothing.
 * In the address of a request it can only be `%00`; bodies are up to the contracts.
 */
export const refuseNul = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.url.includes('%00')) {
    throw new TargusError('bad_request', 'the address contains a NUL character');
  }
  await next();
});
