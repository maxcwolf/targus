import { ReviewRequest } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { sessionAuth } from '../middleware/auth.ts';
import { jsonBody } from '../middleware/json-body.ts';

/** `/api/snapshots/*`: a reviewer's decision on one snapshot. Its comments are in comments.ts. */
export const snapshotsRoute = new Hono<AppEnv>().post('/:id/review', sessionAuth, async (c) => {
  const { decision, reason } = await jsonBody(c, ReviewRequest);
  const { services, reviewer } = c.var;
  return c.json(await services.reviewSnapshot(reviewer, c.req.param('id'), decision, reason));
});
