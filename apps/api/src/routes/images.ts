import { TargusError } from '@targus/core';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import type { AppEnv } from '../app-env.ts';
import { errorResponse } from '../errors.ts';
import { projectAuth, readerAuth } from '../middleware/auth.ts';

/** Largest PNG the API accepts; a 3x full-screen capture is a few hundred KB. */
export const maxImageBytes = 10 * 1024 * 1024;

const limitImageBody = bodyLimit({
  maxSize: maxImageBytes,
  onError: (c) =>
    errorResponse(c as Context<AppEnv>, 'bad_request', 'image larger than 10 MB', 413),
});

/**
 * `/api/images/:hash`: content-addressed PNGs in R2. The CLI uploads (and downloads baselines)
 * with its project token; the review UI's `<img>` tags read with the session cookie.
 */
export const imagesRoute = new Hono<AppEnv>()
  .put('/:hash', projectAuth, limitImageBody, async (c) => {
    const contentType = c.req.header('content-type')?.split(';')[0]?.trim();
    if (contentType !== 'image/png') {
      throw new TargusError('bad_request', 'Content-Type must be image/png');
    }
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await c.var.services.uploadImage(c.var.project, c.req.param('hash'), bytes));
  })
  .get('/:hash', readerAuth, async (c) => {
    const bytes = await c.var.services.getImage(c.var.principal, c.req.param('hash'));
    return c.body(new Uint8Array(bytes), 200, {
      // Fixed here, never read from R2 metadata: uploads are checked to be PNGs, and nosniff
      // stops a browser from second-guessing the type and running the bytes as HTML or script.
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
      // The bytes behind a hash never change, but who may read them does: after a day the browser
      // asks again, so a reviewer who left the org does not keep the images they once opened.
      'cache-control': 'private, max-age=86400',
    });
  });
