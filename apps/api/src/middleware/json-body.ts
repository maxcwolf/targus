import { TargusError } from '@targus/core';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

import type { AppEnv } from '../app-env.ts';
import { errorResponse } from '../errors.ts';

const kilobyte = 1024;

/** How large a JSON body may be, and what to call it when it is larger. */
export interface JsonLimit {
  readonly maxBytes: number;
  readonly what: string;
}

/** Enough for every form and button of the review UI. A route that needs more says so. */
const defaultLimit: JsonLimit = { maxBytes: 64 * kilobyte, what: 'request body' };

/** The stories of a build: about 600 bytes each in its results, so over 8,000 of them. */
export const buildLimit: JsonLimit = { maxBytes: 5 * kilobyte * kilobyte, what: 'request body' };

function sizeName(bytes: number): string {
  const kilobytes = bytes / kilobyte;
  return kilobytes < kilobyte ? `${String(kilobytes)} KB` : `${String(kilobytes / kilobyte)} MB`;
}

/** The body as text. It stops reading, and answers 413, once the body is over the limit. */
async function readText(c: Context, { maxBytes, what }: JsonLimit): Promise<string> {
  const refuseOver = (bytes: number) => {
    if (bytes <= maxBytes) return;
    const message = `${what} larger than ${sizeName(maxBytes)}`;
    const res = errorResponse(c as Context<AppEnv>, 'bad_request', message, 413);
    throw new HTTPException(413, { res });
  };
  refuseOver(Number(c.req.header('content-length') ?? 0));
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  // The header can be missing, so what arrives is counted too.
  const body = c.req.raw.body as ReadableStream<Uint8Array> | null;
  for await (const chunk of body ?? []) {
    bytes += chunk.byteLength;
    refuseOver(bytes);
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** Parse the request body as JSON and validate it with a core contract, else `bad_request`. */
export async function jsonBody<T extends z.ZodType>(
  c: Context,
  schema: T,
  limit: JsonLimit = defaultLimit,
): Promise<z.output<T>> {
  const text = await readText(c, limit);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new TargusError('bad_request', 'request body is not valid JSON');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new TargusError('bad_request', z.prettifyError(parsed.error));
  return parsed.data;
}
