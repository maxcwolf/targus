import { QuarantineRequest } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { sessionAuth } from '../middleware/auth.ts';
import { jsonBody } from '../middleware/json-body.ts';

/**
 * `/api/snapshots/:id/quarantine` and `/flakiness`: about the story a snapshot shows, in every build
 * of its platform (ADR 0061).
 */
export const snapshotQuarantineRoute = new Hono<AppEnv>()
  .put('/:id/quarantine', sessionAuth, async (c) => {
    const request = await jsonBody(c, QuarantineRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.quarantineStory(reviewer, c.req.param('id'), request));
  })
  .delete('/:id/quarantine', sessionAuth, async (c) =>
    c.json(await c.var.services.releaseStory(c.var.reviewer, c.req.param('id'))),
  )
  .get('/:id/flakiness', sessionAuth, async (c) =>
    c.json(await c.var.services.getFlakiness(c.var.reviewer, c.req.param('id'))),
  );

/** `/api/projects/:id/quarantine`: the project's quarantined stories. */
export const projectQuarantineRoute = new Hono<AppEnv>().get(
  '/:id/quarantine',
  sessionAuth,
  async (c) => c.json(await c.var.services.listQuarantine(c.var.reviewer, c.req.param('id'))),
);
