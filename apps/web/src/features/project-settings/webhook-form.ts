import {
  type CreateWebhookRequest,
  type WebhookEventName,
  type WebhookKind,
  webhookUrlProblem,
} from '@targus/core/browser';

/** What is typed about a webhook. */
export interface WebhookFields {
  readonly url: string;
  /** Null until somebody types one: the name is then a suggestion that follows the address. */
  readonly name: string | null;
  readonly events: readonly WebhookEventName[];
}

export const newWebhook: WebhookFields = {
  url: '',
  name: null,
  events: ['build.needs_review', 'build.failed', 'build.reviewed'],
};

/** The name a webhook gets when nobody types one: "Slack", or the host of the address. */
export function nameOf(kind: WebhookKind, { name, url }: WebhookFields): string {
  if (kind === 'slack') return name === null || name.trim() === '' ? 'Slack' : name;
  if (name !== null) return name;
  return URL.canParse(url) ? new URL(url).hostname : '';
}

export interface WebhookErrors {
  readonly url?: string;
  readonly name?: string;
  readonly events?: string;
}

export const noName = 'Enter a name, to tell the webhooks apart.';
export const noEvents = 'Choose at least one.';

/** What is wrong with the fields. `origin` is where targus itself is. */
export function errorsIn(kind: WebhookKind, fields: WebhookFields, origin: string): WebhookErrors {
  const url = webhookUrlProblem(kind, fields.url.trim(), origin);
  return {
    ...(url !== null && { url }),
    ...(url === null && nameOf(kind, fields).trim() === '' && { name: noName }),
    ...(fields.events.length === 0 && { events: noEvents }),
  };
}

export function requestOf(kind: WebhookKind, fields: WebhookFields): CreateWebhookRequest {
  const { url, events } = fields;
  return { kind, name: nameOf(kind, fields).trim(), url: url.trim(), events: [...events] };
}
