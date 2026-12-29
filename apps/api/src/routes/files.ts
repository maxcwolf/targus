import { maxProjectFileBytes } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { projectAuth } from '../middleware/auth.ts';
import { feature } from '../middleware/feature.ts';
import { limitBody } from '../middleware/limit-body.ts';

/**
 * `PUT /api/files/:hash`: the CLI sends the files of a Storybook it publishes. Any type is taken,
 * and none is kept: a file is served only as part of a Storybook (`storybook-files.ts`), which
 * decides the type from the path.
 */
export const filesRoute = new Hono<AppEnv>()
  .use(feature('publishedStorybook'))
  .put('/:hash', projectAuth, limitBody(maxProjectFileBytes, 'file'), async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await c.var.services.uploadFile(c.var.project, c.req.param('hash'), bytes));
  });
