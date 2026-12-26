import { BuildStories, maxBuildStoriesBytes } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { projectAuth, readerAuth } from '../middleware/auth.ts';
import { jsonBody } from '../middleware/json-body.ts';

const storiesLimit = { maxBytes: maxBuildStoriesBytes, what: 'document' };

/** `/api/builds/:id/stories`: what the CLI found out about the stories of a build. */
export const buildStoriesRoute = new Hono<AppEnv>()
  .put('/:id/stories', projectAuth, async (c) => {
    const stories = await jsonBody(c, BuildStories, storiesLimit);
    return c.json(await c.var.services.putBuildStories(c.var.project, c.req.param('id'), stories));
  })
  .get('/:id/stories', readerAuth, async (c) => {
    const stories = await c.var.services.getBuildStories(c.var.principal, c.req.param('id'));
    return c.body(stories, 200, {
      'content-type': 'application/json',
      'x-content-type-options': 'nosniff',
    });
  });
