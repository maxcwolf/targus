import { GetStorybookQuery, PublishStorybookRequest, TargusError } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { projectAuth, sessionAuth } from '../middleware/auth.ts';
import { feature } from '../middleware/feature.ts';
import { jsonBody } from '../middleware/json-body.ts';
import { limitBody } from '../middleware/limit-body.ts';

/**
 * Enough for 2,000 files with paths of 512 ASCII characters. It also keeps the list of files
 * well within the 2 MB a D1 row may have: it is stored without the spaces it was sent with.
 */
export const maxPublishBytes = 1.5 * 1024 * 1024;

/** `/api/storybooks/*`: the CLI publishes the static Storybook of a commit (ADR 0052). */
export const storybooksRoute = new Hono<AppEnv>()
  .use(feature('publishedStorybook'))
  .post('/', projectAuth, limitBody(maxPublishBytes, 'list of files'), async (c) => {
    const request = await jsonBody(c, PublishStorybookRequest);
    return c.json(await c.var.services.publishStorybook(c.var.project, request), 201);
  })
  .post('/:id/complete', projectAuth, async (c) =>
    c.json(await c.var.services.completeStorybook(c.var.project, c.req.param('id'))),
  );

/** `GET /api/projects/:id/storybook`: the review UI asks for the Storybook to show. */
export const projectStorybookRoute = new Hono<AppEnv>().get(
  '/:id/storybook',
  feature('publishedStorybook'),
  sessionAuth,
  async (c) => {
    const query = GetStorybookQuery.safeParse(c.req.query());
    if (!query.success) {
      throw new TargusError('bad_request', 'sha (40 hex digits) or branch is required');
    }
    const { services, reviewer } = c.var;
    const found = await services.getStorybook(reviewer, c.req.param('id'), query.data);
    // The answer holds a link that works without a session, so no cache keeps it.
    return c.json(found, 200, { 'cache-control': 'no-store' });
  },
);
