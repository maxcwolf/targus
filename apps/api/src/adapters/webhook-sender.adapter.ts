import { slackRefusal } from '@targus/core';

import type { WebhookMessage, WebhookSender } from '../ports/webhook-sender.ts';

const timeoutMs = 5_000;

/** Slack answers with one word; nothing longer is read. */
const maxAnswerBytes = 100;

/** The first bytes of an answer as text. The rest of it is not waited for. */
async function startOf(response: Response): Promise<string> {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader();
  if (reader === undefined) return '';
  const { value } = await reader.read();
  await reader.cancel();
  return new TextDecoder().decode(value?.slice(0, maxAnswerBytes)).trim();
}

function codeOfStatus({ status }: Response): string {
  // 0 is a redirect that `redirect: 'manual'` hides, as Node does.
  if (status === 0 || (status >= 300 && status < 400)) return 'redirect';
  // Cloudflare answers a Worker with one of these when it cannot reach or find the server.
  if (status >= 520 && status <= 530) return 'network';
  return `http_${String(status)}`;
}

/** What the answer means. No answer is kept: it may be a page of somebody's private network. */
async function outcomeOf(kind: WebhookMessage['kind'], response: Response): Promise<string | null> {
  if (response.ok || kind !== 'slack') {
    await response.body?.cancel();
    return response.ok ? null : codeOfStatus(response);
  }
  return slackRefusal(await startOf(response)) ?? codeOfStatus(response);
}

/** `WebhookSender` over `fetch`. */
export function createWebhookSender(send: typeof fetch = fetch): WebhookSender {
  return {
    async send({ kind, url, headers, body }) {
      const signal = AbortSignal.timeout(timeoutMs);
      try {
        const response = await send(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': 'targus', ...headers },
          body,
          redirect: 'manual',
          signal,
        });
        return await outcomeOf(kind, response);
      } catch {
        // The error is not kept either: its message can contain the address.
        return signal.aborted ? 'timeout' : 'network';
      }
    },
  };
}
