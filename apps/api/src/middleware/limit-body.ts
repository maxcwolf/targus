import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import type { AppEnv } from '../app-env.ts';
import { errorResponse } from '../errors.ts';

/** Answer 413 to a body over `maxSize` bytes, before it is read; `what` names it in the message. */
export function limitBody(maxSize: number, what: string) {
  const megabytes = String(maxSize / 1024 / 1024);
  return bodyLimit({
    maxSize,
    onError: (c) =>
      errorResponse(
        c as Context<AppEnv>,
        'bad_request',
        `${what} larger than ${megabytes} MB`,
        413,
      ),
  });
}
