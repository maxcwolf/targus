import {
  ConnectInstallationRequest,
  CreateProjectRequest,
  ResetProjectTokenRequest,
} from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { adminAuth } from '../middleware/auth.ts';
import { jsonBody } from '../middleware/json-body.ts';

/**
 * `/api/admin/*`, behind the `ADMIN_TOKEN` bearer token: create a project, connect the App
 * installation of a project's account, and replace a project's tokens.
 */
export const adminRoute = new Hono<AppEnv>()
  .use(adminAuth)
  .post('/projects', async (c) => {
    const request = await jsonBody(c, CreateProjectRequest);
    return c.json(await c.var.services.createProject(request), 201);
  })
  .post('/projects/installation', async (c) => {
    const request = await jsonBody(c, ConnectInstallationRequest);
    return c.json(await c.var.services.connectInstallation(request));
  })
  .post('/projects/token', async (c) => {
    const { repo } = await jsonBody(c, ResetProjectTokenRequest);
    return c.json(await c.var.services.resetProjectTokens(repo), 201);
  });
