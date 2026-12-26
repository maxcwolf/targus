import { describe, expect, it, vi } from 'vitest';

import type { WebhookMessage } from '../ports/webhook-sender.ts';
import { createWebhookSender } from './webhook-sender.adapter.ts';

const generic: WebhookMessage = {
  kind: 'generic',
  url: 'https://hook.example.com/targus',
  headers: { 'webhook-id': 'msg_1' },
  body: '{}',
};
const slack: WebhookMessage = { ...generic, kind: 'slack' };

const answering = (response: () => Response) =>
  createWebhookSender(() => Promise.resolve(response()));

/** An answer whose body says whether it was read or cancelled. */
function watched(status: number, text: string) {
  const seen = { read: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        seen.read += 1;
        controller.enqueue(new TextEncoder().encode(text));
      },
      cancel() {
        seen.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { seen, response: new Response(body, { status }) };
}

describe('createWebhookSender', () => {
  it('posts the message as JSON and follows no redirect', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const sender = createWebhookSender((input, init) => {
      calls.push({ url: new Request(input).url, init });
      return Promise.resolve(new Response('ok'));
    });

    expect(await sender.send(generic)).toBeNull();

    expect(calls).toMatchObject([
      {
        url: generic.url,
        init: {
          method: 'POST',
          redirect: 'manual',
          body: '{}',
          headers: {
            'content-type': 'application/json',
            'user-agent': 'targus',
            'webhook-id': 'msg_1',
          },
        },
      },
    ]);
  });

  it.each([
    [204, null],
    [302, 'redirect'],
    [404, 'http_404'],
    [429, 'http_429'],
    [500, 'http_500'],
    [520, 'network'],
    [530, 'network'],
    [531, 'http_531'],
  ])('takes a %i as %s', async (status, code) => {
    const sender = answering(() => new Response(null, { status }));

    expect(await sender.send(generic)).toBe(code);
  });
});

describe('createWebhookSender and what a receiver answers', () => {
  it('never reads what a generic receiver answers', async () => {
    const refused = watched(500, 'internal page');
    const taken = watched(200, 'internal page');

    await answering(() => refused.response).send(generic);
    await answering(() => taken.response).send(generic);

    expect([refused.seen, taken.seen]).toEqual([
      { read: 0, cancelled: true },
      { read: 0, cancelled: true },
    ]);
  });

  it("knows Slack's words, and keeps no other text", async () => {
    const known = watched(404, 'no_service\n');
    const other = watched(403, `invalid_token ${'x'.repeat(200)}`);

    expect(await answering(() => known.response).send(slack)).toBe('slack_no_service');
    expect(await answering(() => other.response).send(slack)).toBe('http_403');
    expect(await answering(() => new Response(null, { status: 503 })).send(slack)).toBe('http_503');
    expect(known.seen).toEqual({ read: 1, cancelled: true });
  });

  it('says when nobody could be reached, without the address', async () => {
    const sender = createWebhookSender(() =>
      Promise.reject(new TypeError(`fetch failed: ${generic.url}`)),
    );

    expect(await sender.send(generic)).toBe('network');
  });

  it('gives up after the time it has', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    const sender = createWebhookSender((_url, init) => {
      init?.signal?.throwIfAborted();
      return Promise.resolve(new Response('late'));
    });

    expect(await sender.send(generic)).toBe('timeout');
    expect(timeout).toHaveBeenCalledWith(5_000);
    timeout.mockRestore();
  });
});
