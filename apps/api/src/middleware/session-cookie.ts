import { TargusError, type TargusErrorCode } from '@targus/core';
import type { Context } from 'hono';
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import type { CookieOptions } from 'hono/utils/cookie';
import { z } from 'zod';

import { sessionLifetimeSeconds, type CookieSettings, type Services } from '../services/index.ts';

// Both cookies are signed with SESSION_SECRET, HttpOnly, and SameSite=Lax. Lax keeps the cookie
// off cross-site POSTs; the same-origin check in middleware/auth.ts (ADR 0015) is the CSRF
// defence that does not depend on it, since same-site is wider than same-origin.

const sessionCookie = 'targus_session';

/**
 * The state cookie of one sign-in, named after its state, so that signing in from two tabs at once
 * leaves each its own.
 */
const oauthCookie = (state: string): string => `targus_oauth_${state.slice(0, 8)}`;

/** What a state looks like; a query that holds anything else names no cookie. */
const statePattern = /^[\w-]{8,}$/;

/** How long the browser has to come back from GitHub's consent page. */
const oauthStateSeconds = 600;

const OAuthState = z.object({ state: z.string().min(1), returnTo: z.string().startsWith('/') });
type OAuthState = z.infer<typeof OAuthState>;

/**
 * On HTTPS the names start with `__Host-`, which a browser accepts only from this very host, so a
 * page on a sibling subdomain cannot plant a session of its own (ADR 0053). Plain HTTP, a local
 * server, cannot have such cookies.
 */
function prefixOf(settings: CookieSettings): 'host' | undefined {
  return settings.secure ? 'host' : undefined;
}

function options(settings: CookieSettings, maxAge: number): CookieOptions {
  const { secure } = settings;
  const shared = { httpOnly: true, sameSite: 'Lax', path: '/', secure, maxAge } as const;
  return secure ? { ...shared, prefix: 'host' } : shared;
}

/**
 * The request's cookie settings. Without `SESSION_SECRET` there are no sessions, so session
 * routes fail with `code` (401 for API routes, 501 for login).
 */
export function requireCookieSettings(
  services: Pick<Services, 'cookieSettings'>,
  code: TargusErrorCode,
): CookieSettings {
  const settings = services.cookieSettings();
  if (settings === null) throw new TargusError(code, 'sessions are not configured');
  return settings;
}

/** The verified session id, or null when the cookie is missing or its signature is wrong. */
export async function readSessionId(c: Context, settings: CookieSettings): Promise<string | null> {
  const value = await getSignedCookie(c, settings.secret, sessionCookie, prefixOf(settings));
  return typeof value === 'string' && value !== '' ? value : null;
}

export async function writeSessionCookie(
  c: Context,
  settings: CookieSettings,
  sessionId: string,
): Promise<void> {
  const cookieOptions = options(settings, sessionLifetimeSeconds);
  await setSignedCookie(c, sessionCookie, sessionId, settings.secret, cookieOptions);
}

export function clearSessionCookie(c: Context, settings: CookieSettings): void {
  deleteCookie(c, sessionCookie, options(settings, 0));
}

export async function writeOAuthState(
  c: Context,
  settings: CookieSettings,
  value: OAuthState,
): Promise<void> {
  const cookieOptions = options(settings, oauthStateSeconds);
  const name = oauthCookie(value.state);
  await setSignedCookie(c, name, JSON.stringify(value), settings.secret, cookieOptions);
}

/**
 * Read and clear the cookie of the sign-in that GitHub answers with `state`; null when there is no
 * such cookie, or it is forged, malformed or of another state.
 */
export async function takeOAuthState(
  c: Context,
  settings: CookieSettings,
  state: string | undefined,
): Promise<OAuthState | null> {
  if (state === undefined || !statePattern.test(state)) return null;
  const name = oauthCookie(state);
  const value = await getSignedCookie(c, settings.secret, name, prefixOf(settings));
  deleteCookie(c, name, options(settings, 0));
  if (typeof value !== 'string') return null;
  try {
    const parsed = OAuthState.safeParse(JSON.parse(value));
    return parsed.success && parsed.data.state === state ? parsed.data : null;
  } catch {
    return null;
  }
}
