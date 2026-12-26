import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { feature } from '../middleware/feature.ts';
import { storybookFileResponse } from './storybook-response.ts';

/**
 * `GET /api/storybook-files/:token/*`: the files of a published Storybook, for an iframe or a tab
 * that runs them in a sandbox. The token is the only credential: a session cookie is neither
 * needed nor read (ADR 0052).
 */
export const storybookFilesRoute = new Hono<AppEnv>().get(
  '/:token/:path{.+}',
  feature('publishedStorybook'),
  async (c) => {
    const path = c.req.param('path');
    const bytes = await c.var.services.readStorybookFile(c.req.param('token'), path);
    return storybookFileResponse(path, bytes);
  },
);
