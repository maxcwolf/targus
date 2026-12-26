import { Hono } from 'hono';

import type { AppEnv } from '../app-env.ts';
import { failureReason } from '../logging/request-log.ts';
import { sessionAuth } from '../middleware/auth.ts';
import {
  clearSessionCookie,
  requireCookieSettings,
  takeOAuthState,
  writeOAuthState,
  writeSessionCookie,
} from '../middleware/session-cookie.ts';
import { returnWithProblem, type SignInProblem } from '../services/index.ts';

/**
 * `/api/auth/*`: GitHub login through the targus App's OAuth flow (plan.md section 5.2). The
 * state travels in a signed short-lived cookie; the session is a signed HttpOnly cookie. A
 * sign-in that fails goes back to the page it started from with `?signin=<problem>`, where the
 * review UI says what happened and offers to try again.
 */
export const authRoute = new Hono<AppEnv>()
  .get('/github', async (c) => {
    const settings = requireCookieSettings(c.var.services, 'not_implemented');
    const login = c.var.services.beginLogin(c.req.query('returnTo'));
    await writeOAuthState(c, settings, { state: login.state, returnTo: login.returnTo });
    return c.redirect(login.url, 302);
  })
  .get('/github/callback', async (c) => {
    const settings = requireCookieSettings(c.var.services, 'not_implemented');
    const { code, state, error } = c.req.query();
    const saved = await takeOAuthState(c, settings, state);
    // The reviewer's browser is here, so every failure sends it to a page, not to JSON.
    const back = (problem: SignInProblem) =>
      c.redirect(returnWithProblem(saved?.returnTo ?? '/', problem), 302);
    if (error === 'access_denied') return back('cancelled');
    if (saved === null) return back('expired');
    try {
      const login = { code, state, expectedState: saved.state };
      const session = await c.var.services.completeLogin(login);
      await writeSessionCookie(c, settings, session.sessionId);
    } catch (failure) {
      c.var.log.warn('sign_in_failed', { reason: failureReason(failure) });
      return back('failed');
    }
    return c.redirect(saved.returnTo, 302);
  })
  .post('/logout', sessionAuth, async (c) => {
    await c.var.services.logout(c.var.reviewer.sessionId);
    clearSessionCookie(c, requireCookieSettings(c.var.services, 'unauthorized'));
    // The browser keeps private screenshots in its cache; whoever uses it next must not see them.
    c.header('clear-site-data', '"cache"');
    return c.body(null, 204);
  });
