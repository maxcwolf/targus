import { MeResponse } from '@targus/core';
import { env, exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { sha256Hex } from '../lib/sha256.ts';
import { appWith, call, workerConfig } from '../../test/support/api.ts';
import { createFakeOAuth, octocat } from '../../test/support/in-memory-auth.ts';
import { createCapturingLogger, fakeObservability } from '../../test/support/logs.ts';
import { signIn, withCookie } from '../../test/support/session.ts';

const app = appWith({ oauth: createFakeOAuth() });

/** The `name=value` pairs of a response's Set-Cookie headers, by name. */
function setCookies(response: Response): Map<string, string> {
  return new Map(
    response.headers.getSetCookie().map((header) => {
      const [pair = ''] = header.split(';');
      return [pair.slice(0, pair.indexOf('=')), header];
    }),
  );
}

const pairOf = (header: string | undefined) => header?.split(';')[0] ?? '';

/** The session id inside a signed `targus_session=<id>.<signature>` Set-Cookie header. */
function sessionIdOf(header: string | undefined): string {
  const value = decodeURIComponent(pairOf(header).slice('targus_session='.length));
  return value.slice(0, value.lastIndexOf('.'));
}

async function storedSessionKeys(): Promise<string[]> {
  const { results } = await env.DB.prepare('SELECT id_hash FROM sessions').all<{
    id_hash: string;
  }>();
  return results.map((row) => row.id_hash);
}

/** The state cookie of a sign-in: each has its own, named after its state. */
function stateCookieOf(response: Response): string | undefined {
  const entries = [...setCookies(response)];
  return entries.find(([name]) => name.startsWith('targus_oauth_'))?.[1];
}

async function startLogin(returnTo: string) {
  const response = await call(`/api/auth/github?returnTo=${encodeURIComponent(returnTo)}`, {}, app);
  const location = new URL(response.headers.get('location') ?? '');
  const stateCookie = stateCookieOf(response);
  return { response, location, stateCookie, state: location.searchParams.get('state') ?? '' };
}

describe('GitHub login round trip', () => {
  it('redirects to GitHub, comes back with a session cookie and lands on returnTo', async () => {
    const start = await startLogin('/builds/b1');
    expect(start.response.status).toBe(302);
    expect(start.location.origin + start.location.pathname).toBe(
      'https://github.test/login/oauth/authorize',
    );
    expect(start.location.searchParams.get('redirect_uri')).toBe(
      'http://localhost:8787/api/auth/github/callback',
    );
    expect(start.stateCookie).toMatch(/HttpOnly/);
    expect(start.stateCookie).toMatch(/SameSite=Lax/);
    expect(start.stateCookie).toMatch(/Max-Age=600/);
    expect(start.stateCookie).not.toMatch(/Secure/);

    const back = await call(
      `/api/auth/github/callback?code=octocat-code&state=${start.state}`,
      { headers: withCookie(pairOf(start.stateCookie)) },
      app,
    );
    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/builds/b1');
    const cookies = setCookies(back);
    expect(stateCookieOf(back)).toMatch(/Max-Age=0/);
    const session = cookies.get('targus_session');
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/SameSite=Lax/);
    expect(session).toMatch(/Path=\//);
    expect(session).toMatch(/Max-Age=2592000/);

    // D1 holds the SHA-256 of the cookie's session id, never the id itself (ADR 0015).
    const sessionId = sessionIdOf(session);
    expect(sessionId).toHaveLength(48);
    const stored = await storedSessionKeys();
    expect(stored).toContain(await sha256Hex(sessionId));
    expect(stored).not.toContain(sessionId);

    const me = await call('/api/me', { headers: withCookie(pairOf(session)) });
    expect(MeResponse.parse(await me.json()).user).toMatchObject({
      login: 'octocat',
      githubId: octocat.githubId,
    });
  });
});

describe('GitHub login callback checks', () => {
  it.each(['//evil.test/phish', '/\t/evil.test/phish', '/.//evil.test/phish'])(
    'sends the unsafe returnTo %j home',
    async (returnTo) => {
      const start = await startLogin(returnTo);
      const back = await call(
        `/api/auth/github/callback?code=octocat-code&state=${start.state}`,
        { headers: withCookie(pairOf(start.stateCookie)) },
        app,
      );

      expect(back.headers.get('location')).toBe('/');
    },
  );

  it('keeps the sign-ins of two tabs apart', async () => {
    const first = await startLogin('/builds/one');
    const second = await startLogin('/builds/two');
    const cookies = withCookie(`${pairOf(first.stateCookie)}; ${pairOf(second.stateCookie)}`);

    for (const [{ state }, path] of [
      [first, '/builds/one'],
      [second, '/builds/two'],
    ] as const) {
      const url = `/api/auth/github/callback?code=octocat-code&state=${state}`;
      const back = await call(url, { headers: cookies }, app);
      expect(back.headers.get('location')).toBe(path);
      expect(setCookies(back).has('targus_session')).toBe(true);
    }
  });
});

const callback = (query: string, cookie: string | undefined, target = app) =>
  call(
    `/api/auth/github/callback?${query}`,
    cookie === undefined ? {} : { headers: withCookie(cookie) },
    target,
  );

describe('a GitHub sign-in that fails', () => {
  it('goes back to the page it started from when the reviewer cancels', async () => {
    const start = await startLogin('/builds/b1?tab=diff');

    const back = await callback(
      `error=access_denied&error_description=x&state=${start.state}`,
      pairOf(start.stateCookie),
    );

    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/builds/b1?tab=diff&signin=cancelled');
    expect(setCookies(back).has('targus_session')).toBe(false);
    expect((await callback('error=access_denied', undefined)).headers.get('location')).toBe(
      '/?signin=cancelled',
    );
  });

  it('opens no session when the state is forged, of another cookie, or has no cookie', async () => {
    const start = await startLogin('/builds/b1');
    const cookie = pairOf(start.stateCookie);
    const sameName = `${start.state.slice(0, 8)}forged`;

    const answers = await Promise.all([
      callback('code=octocat-code&state=forged-state', cookie),
      callback(`code=octocat-code&state=${sameName}`, cookie),
      callback('code=octocat-code&state=%01;', cookie),
      callback(`code=octocat-code&state=${start.state}`, undefined),
      callback(`code=octocat-code&state=${start.state}`, `${cookie}x`),
      callback('code=octocat-code', cookie),
    ]);

    for (const response of answers) {
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('/?signin=expired');
      expect(setCookies(response).has('targus_session')).toBe(false);
    }
  });

  it('says it failed when GitHub refuses the code, and logs why', async () => {
    const logger = createCapturingLogger();
    const logged = appWith({ oauth: createFakeOAuth() }, fakeObservability(logger));
    const start = await startLogin('/library');

    const back = await callback(
      `code=used-code&state=${start.state}`,
      pairOf(start.stateCookie),
      logged,
    );

    expect(back.headers.get('location')).toBe('/library?signin=failed');
    expect(logger.entries[0]?.warnings).toEqual([
      expect.objectContaining({ event: 'sign_in_failed' }),
    ]);
  });
});

describe('cookies on an HTTPS server', () => {
  const config = { ...workerConfig, publicUrl: 'https://targus.test' };
  const secureApp = appWith({ oauth: createFakeOAuth(), config });

  it('carry the __Host- prefix, so no sibling subdomain can set them', async () => {
    const start = await call('/api/auth/github?returnTo=/library', {}, secureApp);
    const [stateCookie = ''] = start.headers.getSetCookie();
    expect(stateCookie).toMatch(/^__Host-targus_oauth_/);
    const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? '';

    const url = `/api/auth/github/callback?code=octocat-code&state=${state}`;
    const back = await call(url, { headers: { cookie: pairOf(stateCookie) } }, secureApp);
    expect(back.headers.get('location')).toBe('/library');
    const session = setCookies(back).get('__Host-targus_session');
    expect(session).toMatch(/Secure/);
    expect(session).not.toMatch(/Domain/i);

    const me = (cookie: string) => call('/api/me', { headers: { cookie } }, secureApp);
    expect((await me(pairOf(session))).status).toBe(200);
    // The same value without the prefix is what a sibling could have planted.
    expect((await me(pairOf(session).replace('__Host-', ''))).status).toBe(401);
  });
});

describe('GitHub login configuration', () => {
  it('answers 501 when the OAuth client is not configured', async () => {
    const response = await call('/api/auth/github');

    expect(response.status).toBe(501);
    expect(await response.json()).toEqual({
      error: {
        code: 'not_implemented',
        message: 'GitHub login is not configured',
        requestId: response.headers.get('x-request-id'),
      },
    });
  });

  it('answers 501 for login and 401 for session routes without SESSION_SECRET', async () => {
    const base = 'http://targus.test';

    expect((await exports.default.fetch(`${base}/api/auth/github`)).status).toBe(501);
    expect((await exports.default.fetch(`${base}/api/auth/github/callback`)).status).toBe(501);
    expect((await exports.default.fetch(`${base}/api/me`)).status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('deletes the session and clears the cookie', async () => {
    const { cookie } = await signIn('octocat');

    const response = await call('/api/auth/logout', {
      method: 'POST',
      headers: withCookie(cookie),
    });

    expect(response.status).toBe(204);
    expect(setCookies(response).get('targus_session')).toMatch(/Max-Age=0/);
    // The screenshots the browser cached are private to who signed out.
    expect(response.headers.get('clear-site-data')).toBe('"cache"');
    expect((await call('/api/me', { headers: withCookie(cookie) })).status).toBe(401);
    expect((await call('/api/auth/logout', { method: 'POST' })).status).toBe(401);
  });
});
