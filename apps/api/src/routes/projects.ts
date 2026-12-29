import {
  BuildStatus,
  GetLibraryQuery,
  GetStoryHistoryQuery,
  ListBuildsQuery,
  maxBuildsPageLimit,
  maxStoryHistoryLimit,
  Platform,
  TargusError,
} from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { projectAuth, sessionAuth } from '../middleware/auth.ts';
import { feature } from '../middleware/feature.ts';
import { shownImageResponse } from './png-body.ts';

const platforms = Platform.options.join(', ');

/**
 * `/api/projects/*`: what the review UI lists, behind the session, and `current`, the project a
 * CLI token belongs to (401 for a wrong or revoked token).
 */
export const projectsRoute = new Hono<AppEnv>()
  .get('/', sessionAuth, async (c) => c.json(await c.var.services.listProjects(c.var.reviewer)))
  .get('/current', projectAuth, (c) => c.json(c.var.services.currentProject(c.var.project)))
  .get('/:id/builds', sessionAuth, async (c) => {
    const query = ListBuildsQuery.safeParse(c.req.query());
    if (!query.success) {
      const message = `limit must be an integer 1..${String(maxBuildsPageLimit)}; cursor and branch a string; platform one of ${platforms}; status one of ${BuildStatus.options.join(', ')}; pr a number`;
      throw new TargusError('bad_request', message);
    }
    const { services, reviewer } = c.var;
    return c.json(await services.listBuilds(reviewer, c.req.param('id'), query.data));
  })
  .get('/:id/branches', sessionAuth, async (c) =>
    c.json(await c.var.services.listBranches(c.var.reviewer, c.req.param('id'))),
  )
  .get('/:id/library', feature('library'), sessionAuth, async (c) => {
    const query = GetLibraryQuery.safeParse(c.req.query());
    if (!query.success) {
      const message = `platform must be one of ${platforms}, target at most 64 characters, branch and build not empty, and basis accepted or captured`;
      throw new TargusError('bad_request', message);
    }
    const { services, reviewer } = c.var;
    return c.json(await services.getLibrary(reviewer, c.req.param('id'), query.data));
  })
  .get('/:id/images/:hash/thumbnail', sessionAuth, async (c) => {
    const { id, hash } = c.req.param();
    const image = await c.var.services.getThumbnail(c.var.reviewer, id, hash);
    return shownImageResponse(image, c.req.header('if-none-match'));
  })
  .get('/:id/history', sessionAuth, async (c) => {
    const query = GetStoryHistoryQuery.safeParse(c.req.query());
    if (!query.success) {
      const message = `storyId is required; platform must be one of ${platforms}; limit an integer 1..${String(maxStoryHistoryLimit)}`;
      throw new TargusError('bad_request', message);
    }
    const { services, reviewer } = c.var;
    return c.json(await services.getStoryHistory(reviewer, c.req.param('id'), query.data));
  });
