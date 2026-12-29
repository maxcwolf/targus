import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';

import type { AppEnv, PrincipalEnv, ProjectEnv, ReviewerEnv } from '../app-env.ts';
import type { RequestLog } from '../logging/request-log.ts';
import type { Reviewer, Services } from '../services/index.ts';
import { readSessionId, requireCookieSettings } from './session-cookie.ts';

/** The request's services and log, which every env puts on the context. */
interface RequestVars {
  readonly services: Services;
  readonly log: RequestLog;
}

/** The token of an `Authorization: Bearer <token>` header, or null. */
export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? '');
  return match?.[1] ?? null;
}

/** CLI routes: authenticate the project token and put the project on the context. */
export const projectAuth = createMiddleware<ProjectEnv>(async (c, next) => {
  const token = bearerToken(c.req.header('authorization'));
  c.set('project', await c.var.services.authenticateProjectToken(token));
  c.var.log.authenticatedAs('project');
  await next();
});

/** Admin routes: require the `ADMIN_TOKEN` bearer token. */
export const adminAuth = createMiddleware<AppEnv>(async (c, next) => {
  await c.var.services.authenticateAdmin(bearerToken(c.req.header('authorization')));
  c.var.log.authenticatedAs('admin');
  await next();
});

/**
 * The reviewer behind the session cookie. A browser attaches the cookie to whatever request it
 * sends, so the request must also be the review UI's (ADR 0015); bearer-token requests skip this,
 * because no other site can make a browser send that header.
 */
async function reviewerOf(c: Context, { services, log }: RequestVars): Promise<Reviewer> {
  const settings = requireCookieSettings(services, 'unauthorized');
  const reviewer = await services.authenticateSession(await readSessionId(c, settings));
  log.authenticatedAs('reviewer');
  services.assertSameOrigin({
    method: c.req.method,
    origin: c.req.header('origin'),
    secFetchSite: c.req.header('sec-fetch-site'),
    secFetchDest: c.req.header('sec-fetch-dest'),
  });
  return reviewer;
}

/**
 * Review routes: a valid `targus_session` cookie, else 401, and a request of the review UI,
 * else 403. Puts the reviewer on the context.
 */
export const sessionAuth = createMiddleware<ReviewerEnv>(async (c, next) => {
  c.set('reviewer', await reviewerOf(c, c.var));
  await next();
});

/**
 * Routes both the CLI and the review UI read: a request with an `Authorization` header is
 * authenticated as a project token, any other by its session cookie.
 */
export const readerAuth = createMiddleware<PrincipalEnv>(async (c, next) => {
  const header = c.req.header('authorization');
  if (header === undefined) {
    c.set('principal', { kind: 'reviewer', reviewer: await reviewerOf(c, c.var) });
  } else {
    const project = await c.var.services.authenticateProjectToken(bearerToken(header));
    c.var.log.authenticatedAs('project');
    c.set('principal', { kind: 'project', project });
  }
  await next();
});
