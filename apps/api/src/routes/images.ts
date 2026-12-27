import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { projectAuth, readerAuth } from '../middleware/auth.ts';
import { limitBody } from '../middleware/limit-body.ts';
import { pngHeaders, readPngBody } from './png-body.ts';

/** Largest PNG the API accepts; a 3x full-screen capture is a few hundred KB. */
export const maxImageBytes = 10 * 1024 * 1024;

/** The largest thumbnail takes less than this without any compression. */
const maxThumbnailBytes = 1024 * 1024;

/**
 * `/api/images/:hash`: content-addressed PNGs in R2. The CLI uploads (and downloads baselines)
 * with its project token; the review UI's `<img>` tags read with the session cookie. It also sends
 * the thumbnails, which the review UI reads from the project (`projects.ts`).
 */
export const imagesRoute = new Hono<AppEnv>()
  .put('/:hash', projectAuth, limitBody(maxImageBytes, 'image'), async (c) => {
    const bytes = await readPngBody(c.req);
    return c.json(await c.var.services.uploadImage(c.var.project, c.req.param('hash'), bytes));
  })
  .put('/:hash/thumbnail', projectAuth, limitBody(maxThumbnailBytes, 'thumbnail'), async (c) => {
    const bytes = await readPngBody(c.req);
    return c.json(await c.var.services.uploadThumbnail(c.var.project, c.req.param('hash'), bytes));
  })
  .get('/:hash', readerAuth, async (c) => {
    const bytes = await c.var.services.getImage(c.var.principal, c.req.param('hash'));
    return c.body(new Uint8Array(bytes), 200, pngHeaders);
  });
