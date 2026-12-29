import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { server } from '../test/msw.ts';

import {
  ApiRequestError,
  getJson,
  isSignedOut,
  OutdatedPageError,
  postJson,
  SignedOutError,
} from './http.ts';

describe('SignedOutError', () => {
  it('is the one 401 outcome, still an ApiRequestError, worded for reads and for writes', () => {
    const read = new SignedOutError('/api/me', null, 'GET');
    const write = new SignedOutError('/api/snapshots/s1/review', null, 'POST');

    expect(read).toBeInstanceOf(ApiRequestError);
    expect(read.status).toBe(401);
    expect(read.message).toMatch(/^Your session has expired/);
    expect(write.message).toMatch(/^Not saved: /);
    expect(isSignedOut(write)).toBe(true);
    expect(isSignedOut(new ApiRequestError(403, '/api/projects', null))).toBe(false);
  });
});

describe('ApiRequestError.requestId', () => {
  const body = (requestId?: string) => ({
    error: { code: 'internal', message: 'boom', ...(requestId ? { requestId } : {}) },
  });

  it('takes the id from the body before the header', () => {
    expect(new ApiRequestError(500, '/api/x', body('req-body'), 'req-header').requestId).toBe(
      'req-body',
    );
  });

  it('falls back to the header for a body without one', () => {
    expect(new ApiRequestError(500, '/api/x', body(), 'req-header').requestId).toBe('req-header');
    expect(new ApiRequestError(502, '/api/x', '<html>', 'req-header').requestId).toBe('req-header');
    expect(new SignedOutError('/api/me', null, 'GET', 'req-header').requestId).toBe('req-header');
  });

  it('is null when neither carries one', () => {
    expect(new ApiRequestError(500, '/api/x', body()).requestId).toBeNull();
    expect(new ApiRequestError(500, '/api/x', body(), '').requestId).toBeNull();
  });
});

describe('answers that are no use', () => {
  const Answer = z.object({ state: z.enum(['known']) });

  it('says the page is out of date when it cannot read the answer', async () => {
    server.use(
      http.get('*/api/thing', () => HttpResponse.json({ state: 'from a later version' })),
      http.post('*/api/thing', () => HttpResponse.json({})),
    );

    const read = await getJson('/api/thing', Answer).catch((error: unknown) => error);
    expect(read).toBeInstanceOf(OutdatedPageError);
    expect(read).toHaveProperty('message', expect.stringMatching(/^This page is out of date/));
    await expect(postJson('/api/thing', Answer)).rejects.toBeInstanceOf(OutdatedPageError);
  });

  it('says so when there is no answer at all', async () => {
    server.use(http.get('*/api/thing', () => HttpResponse.error()));

    await expect(getJson('/api/thing', Answer)).rejects.toThrow(/^Could not reach targus/);
  });

  it('says so when the connection drops in the middle of the answer', async () => {
    const cutOff = new Response(null);
    vi.spyOn(cutOff, 'text').mockRejectedValue(new TypeError('network error'));
    vi.stubGlobal('fetch', () => Promise.resolve(cutOff));

    await expect(getJson('/api/thing', Answer)).rejects.toThrow(/^Could not reach targus/);
    vi.unstubAllGlobals();
  });
});
