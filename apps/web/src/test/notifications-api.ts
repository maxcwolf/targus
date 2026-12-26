import {
  CreateWebhookRequest,
  type GetCommentAccessResponse,
  maskWebhookUrl,
  UpdateWebhookRequest,
  type Webhook,
} from '@targus/core/browser';
import { http, type HttpHandler, HttpResponse } from 'msw';

import { project, reviewer } from './fixtures.ts';

/** What the stub API answers about `project`'s notifications. */
export interface NotificationsState {
  webhooks: Webhook[];
  commentAccess: GetCommentAccessResponse;
  /** How the next test messages end: null when they arrive, else the code of the error. */
  readonly failTestsWith: (string | null)[];
  /** `METHOD what` and the body of every change, in order. */
  readonly calls: unknown[][];
}

/** A webhook as the API lists it: added by the reviewer, never used. */
export function webhook(changes: Partial<Webhook> & { id: string }): Webhook {
  return {
    kind: 'slack',
    name: changes.id,
    maskedUrl: 'hooks.slack.com/services/…a1B2',
    events: ['build.needs_review', 'build.failed', 'build.reviewed'],
    createdBy: reviewer.login,
    createdAt: '2026-11-01T10:00:00Z',
    lastDelivery: null,
    ...changes,
  };
}

/** The signing secret the stub API makes. */
export const createdSecret = 'whsec_dGVzdC1zZWNyZXQtb2YtdGhlLXN0dWI=';

const one = `*/api/projects/${project.id}`;
const at = '2026-11-04T10:00:00Z';

export function notificationHandlers(state: NotificationsState): HttpHandler[] {
  const change = (id: unknown, changes: Partial<Webhook>) => {
    state.webhooks = state.webhooks.map((known) =>
      known.id === id ? { ...known, ...changes } : known,
    );
    return HttpResponse.json({ webhook: state.webhooks.find((known) => known.id === id) });
  };
  return [
    http.get(`${one}/notifications`, () => HttpResponse.json({ webhooks: state.webhooks })),
    http.get(`${one}/notifications/comment-access`, () => HttpResponse.json(state.commentAccess)),
    http.post(`${one}/webhooks`, async ({ request }) => {
      const body = CreateWebhookRequest.parse(await request.json());
      state.calls.push(['POST webhook', body]);
      const { kind, name, events } = body;
      const isSlack = kind === 'slack';
      const made = webhook({
        ...{ id: `webhook-${name}`, kind, name, events },
        ...(isSlack
          ? { lastDelivery: { ok: true, code: null, at } }
          : { maskedUrl: maskWebhookUrl(kind, body.url) }),
      });
      state.webhooks = [...state.webhooks, made];
      const secret = isSlack ? null : createdSecret;
      return HttpResponse.json({ webhook: made, secret }, { status: 201 });
    }),
    http.patch(`${one}/webhooks/:webhookId`, async ({ params, request }) => {
      const { name, events } = UpdateWebhookRequest.parse(await request.json());
      state.calls.push(['PATCH webhook', params.webhookId, { name, events }]);
      return change(params.webhookId, { ...(name && { name }), ...(events && { events }) });
    }),
    http.delete(`${one}/webhooks/:webhookId`, ({ params }) => {
      state.calls.push(['DELETE webhook', params.webhookId]);
      state.webhooks = state.webhooks.filter(({ id }) => id !== params.webhookId);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${one}/webhooks/:webhookId/test`, ({ params }) => {
      state.calls.push(['TEST webhook', params.webhookId]);
      const code = state.failTestsWith.shift() ?? null;
      return change(params.webhookId, { lastDelivery: { ok: code === null, code, at } });
    }),
  ];
}
