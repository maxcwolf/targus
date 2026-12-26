import { CommentRequest, ResolveThreadRequest } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { sessionAuth } from '../middleware/auth.ts';
import { feature } from '../middleware/feature.ts';
import { jsonBody } from '../middleware/json-body.ts';

/** `/api/builds/:id/comments`: how many comments each snapshot of a build has. */
export const buildCommentsRoute = new Hono<AppEnv>().get(
  '/:id/comments',
  feature('comments'),
  sessionAuth,
  async (c) => c.json(await c.var.services.countComments(c.var.reviewer, c.req.param('id'))),
);

/** `/api/snapshots/:id/comments`: the threads a reviewer sees on a snapshot, and opening one. */
export const snapshotCommentsRoute = new Hono<AppEnv>()
  .get('/:id/comments', feature('comments'), sessionAuth, async (c) =>
    c.json(await c.var.services.listComments(c.var.reviewer, c.req.param('id'))),
  )
  .post('/:id/comments', feature('comments'), sessionAuth, async (c) => {
    const { body } = await jsonBody(c, CommentRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.addComment(reviewer, c.req.param('id'), body), 201);
  });

/** `/api/comments/*`: what a reviewer does to a thread or to a comment of their own. */
export const commentsRoute = new Hono<AppEnv>()
  .post('/:id/replies', feature('comments'), sessionAuth, async (c) => {
    const { body } = await jsonBody(c, CommentRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.replyToThread(reviewer, c.req.param('id'), body), 201);
  })
  .patch('/:id', feature('comments'), sessionAuth, async (c) => {
    const { body } = await jsonBody(c, CommentRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.editComment(reviewer, c.req.param('id'), body));
  })
  .put('/:id/resolved', feature('comments'), sessionAuth, async (c) => {
    const { resolved } = await jsonBody(c, ResolveThreadRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.resolveThread(reviewer, c.req.param('id'), resolved));
  });
