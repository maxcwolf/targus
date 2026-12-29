import {
  CreateProjectTokenRequest,
  DeleteProjectRequest,
  UpdateProjectRequest,
} from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { sessionAuth } from '../middleware/auth.ts';
import { jsonBody } from '../middleware/json-body.ts';

/**
 * `/api/projects/:id` and its tokens: what the project's settings page reads and changes, behind
 * the session. Members of the project's org read; changing anything also needs write access to the
 * repository on GitHub (ADR 0053).
 */
export const projectSettingsRoute = new Hono<AppEnv>()
  .get('/:id', sessionAuth, async (c) =>
    c.json(await c.var.services.getProject(c.var.reviewer, c.req.param('id'))),
  )
  .patch('/:id', sessionAuth, async (c) => {
    const changes = await jsonBody(c, UpdateProjectRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.updateProject(reviewer, c.req.param('id'), changes));
  })
  .delete('/:id', sessionAuth, async (c) => {
    const request = await jsonBody(c, DeleteProjectRequest);
    await c.var.services.deleteProject(c.var.reviewer, c.req.param('id'), request);
    return c.body(null, 204);
  })
  .get('/:id/tokens', sessionAuth, async (c) =>
    c.json(await c.var.services.listProjectTokens(c.var.reviewer, c.req.param('id'))),
  )
  .post('/:id/tokens', sessionAuth, async (c) => {
    const request = await jsonBody(c, CreateProjectTokenRequest);
    const { services, reviewer } = c.var;
    return c.json(await services.createProjectToken(reviewer, c.req.param('id'), request), 201);
  })
  .delete('/:id/tokens/:tokenId', sessionAuth, async (c) => {
    const { id, tokenId } = c.req.param();
    await c.var.services.revokeProjectToken(c.var.reviewer, id, tokenId);
    return c.body(null, 204);
  });
