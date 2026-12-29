import { z } from 'zod';

/** The API's error body: `{ error: { code, message, requestId } }` (apps/api/src/errors.ts). */
const ApiErrorBody = z.object({
  error: z.object({ code: z.string().min(1), message: z.string().min(1) }),
});

/** Parsed apart from the rest, so a body from an older API without the id still parses. */
const RequestIdBody = z.object({ error: z.object({ requestId: z.string().min(1) }) });

/** The response header that carries the request id (ADR 0020). */
const requestIdHeader = 'x-request-id';

/** A non-2xx response from the targus API, with the error code when the body carried one. */
export class ApiRequestError extends Error {
  override readonly name: string = 'ApiRequestError';
  readonly status: number;
  /** The API error code (`forbidden`, `not_found`, ...), or null when the body had none. */
  readonly code: string | null;
  /**
   * The id of the request's log line (ADR 0020): from the body, else from the `x-request-id`
   * header (`headerRequestId`), else null.
   */
  readonly requestId: string | null;

  constructor(status: number, path: string, body: unknown, headerRequestId: string | null = null) {
    const parsed = ApiErrorBody.safeParse(body);
    super(parsed.success ? parsed.data.error.message : `targus API answered ${status} for ${path}`);
    this.status = status;
    this.code = parsed.success ? parsed.data.error.code : null;
    const withId = RequestIdBody.safeParse(body);
    const fromHeader = headerRequestId === '' ? null : headerRequestId;
    this.requestId = withId.success ? withId.data.error.requestId : fromHeader;
  }
}

/**
 * A 401: the session cookie is missing or has expired. Every API call rejects with this one
 * type, so the app can treat "signed out" in one place (app/query-client.ts) instead of per
 * feature. The message is what a failed action shows next to its button.
 */
export class SignedOutError extends ApiRequestError {
  override readonly name: string = 'SignedOutError';

  constructor(path: string, body: unknown, method: string, headerRequestId: string | null = null) {
    super(401, path, body, headerRequestId);
    this.message =
      method === 'GET'
        ? 'Your session has expired. Sign in again to continue.'
        : 'Not saved: your session has expired. Sign in again, then retry.';
  }
}

/** True for the signed-out outcome of any API call. */
export function isSignedOut(error: unknown): error is SignedOutError {
  return error instanceof SignedOutError;
}

/** The API could not be reached at all: no network, or no server at the other end. */
class UnreachableError extends Error {
  override readonly name = 'UnreachableError';

  constructor(options: ErrorOptions) {
    super('Could not reach targus. Check your connection, then try again.', options);
  }
}

/**
 * The API answered with something this page does not know, such as a state added by a deploy that
 * happened while the tab was open. Only loading the app again helps, so it is never retried.
 */
export class OutdatedPageError extends Error {
  override readonly name = 'OutdatedPageError';

  constructor(options: ErrorOptions) {
    super('This page is out of date with the server. Reload it to continue.', options);
  }
}

/** Whether the API said no. After any other error it may have done what was asked. */
export function isRefusal(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status < 500;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/**
 * The only `fetch` in the web app (ESLint `no-restricted-globals` outside api-client/). The
 * session cookie rides along because every call is same-origin.
 */
async function request(path: string, init: RequestInit): Promise<unknown> {
  const unreachable = (cause: unknown): never => {
    throw new UnreachableError({ cause });
  };
  const response = await fetch(new URL(path, globalThis.location.href), {
    ...init,
    credentials: 'same-origin',
  }).catch(unreachable);
  const body = await readBody(response).catch(unreachable);
  const requestId = response.headers.get(requestIdHeader);
  if (response.status === 401) {
    throw new SignedOutError(path, body, init.method ?? 'GET', requestId);
  }
  if (!response.ok) throw new ApiRequestError(response.status, path, body, requestId);
  return body;
}

function parse<Schema extends z.ZodType>(schema: Schema, body: unknown): z.output<Schema> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new OutdatedPageError({ cause: parsed.error });
  return parsed.data;
}

/** `GET` a JSON resource and validate it against its shared zod contract from @targus/core. */
export async function getJson<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  const body = await request(path, { headers: { accept: 'application/json' } });
  return parse(schema, body);
}

/** `POST` an optional JSON body; the response is validated when a schema is given. */
export function postJson<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  body?: unknown,
): Promise<z.output<Schema>> {
  return sendJson('POST', path, schema, body);
}

/** Any other request that changes something, as `postJson`. `z.null()` is an empty answer (204). */
export async function sendJson<Schema extends z.ZodType>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  schema: Schema,
  body?: unknown,
): Promise<z.output<Schema>> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return parse(schema, await request(path, init));
}
