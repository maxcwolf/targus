import { TargusError } from '@targus/core';
import type { HonoRequest } from 'hono';

import type { ShownImage } from '../services/index.ts';

/** The body of a request that sends a PNG. That it is one is for the service to check. */
export async function readPngBody(request: HonoRequest): Promise<Uint8Array> {
  const contentType = request.header('content-type')?.split(';')[0]?.trim();
  if (contentType !== 'image/png') {
    throw new TargusError('bad_request', 'Content-Type must be image/png');
  }
  return new Uint8Array(await request.arrayBuffer());
}

/** How long a browser shows a picture that a better one is about to replace. */
const stopgapCaching = 'private, max-age=300';

/**
 * A picture of a list. Its address is that of the image it stands for, so the bytes behind it change
 * once, when the thumbnail arrives. The `etag` spares a browser that asks again the same bytes.
 */
export async function shownImageResponse(
  { hash, bytes, isStopgap }: ShownImage,
  ifNoneMatch: string | undefined,
): Promise<Response> {
  const headers = {
    ...pngHeaders,
    etag: `"${hash}"`,
    ...(isStopgap ? { 'cache-control': stopgapCaching } : {}),
  };
  const response = new Response(bytes, { headers });
  if (ifNoneMatch?.includes(hash) !== true) return response;
  await response.body?.cancel();
  return new Response(null, { status: 304, headers });
}

export const pngHeaders = {
  // Fixed here, never read from R2 metadata: uploads are checked to be PNGs, and nosniff
  // stops a browser from second-guessing the type and running the bytes as HTML or script.
  'content-type': 'image/png',
  'x-content-type-options': 'nosniff',
  // The bytes behind a hash never change, but who may read them does: after a day the browser
  // asks again, so a reviewer who left the org does not keep the images they once opened.
  'cache-control': 'private, max-age=86400',
} as const;
