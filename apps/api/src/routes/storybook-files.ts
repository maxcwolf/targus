import { TargusError } from '@targus/core';
import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { feature } from '../middleware/feature.ts';
import { storybookFileResponse } from './storybook-response.ts';

/** What the review UI's own page asks for: the frame the Storybook runs in, and data. */
const ownPageMayLoad = new Set(['iframe', 'empty']);

const needsNewerBrowser =
  'a published Storybook opens only over https, and in Safari 16.4 or another browser as new';

/**
 * `GET /api/storybook-files/:token/*`: the files of a published Storybook, for the iframe that
 * runs them in a sandbox. The token is the only credential: a session cookie is neither needed nor
 * read (ADR 0052).
 *
 * The browser says what a file is for. Two uses are refused, because the files are on the review
 * UI's own host: a tab, where a sandboxed page can still put any address of that host in the
 * address bar, and code for the review UI's page, whose policy trusts scripts from its own host.
 * Inside the sandbox every request is `cross-site`. A browser that does not say what a file is for
 * gets none, since it may be for a tab: each one the review UI runs in says so over https.
 */
export const storybookFilesRoute = new Hono<AppEnv>().get(
  '/:token/:path{.+}',
  feature('publishedStorybook'),
  async (c) => {
    const { services } = c.var;
    const token = c.req.param('token');
    const usedFor = c.req.header('sec-fetch-dest');
    if (usedFor === 'document') return c.redirect(await services.storybookPageOf(token));
    if (usedFor === undefined) throw new TargusError('forbidden', needsNewerBrowser);
    const byOwnPage = c.req.header('sec-fetch-site') === 'same-origin';
    if (byOwnPage && !ownPageMayLoad.has(usedFor)) {
      throw new TargusError('not_found', 'a Storybook file is served to its own frame only');
    }
    const path = c.req.param('path');
    return storybookFileResponse(path, await services.readStorybookFile(token, path));
  },
);
