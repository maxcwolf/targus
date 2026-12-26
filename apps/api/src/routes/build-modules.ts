import { maxModulesBytes } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { projectAuth } from '../middleware/auth.ts';
import { limitBody } from '../middleware/limit-body.ts';

/** `/api/builds/:id/modules`: the gzipped list of what a build's stories were bundled from. */
export const buildModulesRoute = new Hono<AppEnv>()
  .put('/:id/modules', projectAuth, limitBody(maxModulesBytes, 'module list'), async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await c.var.services.putBuildModules(c.var.project, c.req.param('id'), bytes));
  })
  .get('/:id/modules', projectAuth, async (c) => {
    const modules = await c.var.services.getBuildModules(c.var.project, c.req.param('id'));
    // Not `content-encoding`: the CLI unpacks the list itself, up to a limit.
    return c.body(modules, 200, {
      'content-type': 'application/gzip',
      'x-content-type-options': 'nosniff',
    });
  });
