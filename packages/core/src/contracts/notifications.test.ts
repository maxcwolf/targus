import { describe, expect, it } from 'vitest';

import { CreateWebhookRequest, UpdateWebhookRequest } from './notifications.ts';

const request = {
  kind: 'slack',
  name: ' Slack ',
  url: ' https://hooks.slack.com/services/a/b/c ',
  events: ['build.failed'],
};

describe('CreateWebhookRequest', () => {
  it('trims what was pasted', () => {
    expect(CreateWebhookRequest.parse(request)).toMatchObject({
      name: 'Slack',
      url: 'https://hooks.slack.com/services/a/b/c',
    });
  });

  it.each([
    ['no event', { events: [] }],
    ['an event twice', { events: ['build.failed', 'build.failed'] }],
    ['an unknown event', { events: ['build.passed'] }],
    ['an address that is too long', { url: `https://example.com/${'a'.repeat(2048)}` }],
    ['no name', { name: ' ' }],
  ])('refuses %s', (_what, fields) => {
    expect(CreateWebhookRequest.safeParse({ ...request, ...fields }).success).toBe(false);
  });
});

describe('UpdateWebhookRequest', () => {
  it('changes the name, the events or both, and never the address', () => {
    expect(UpdateWebhookRequest.safeParse({ name: 'Team' }).success).toBe(true);
    expect(UpdateWebhookRequest.safeParse({ events: ['build.failed'] }).success).toBe(true);
    expect(UpdateWebhookRequest.safeParse({}).success).toBe(false);
    expect(UpdateWebhookRequest.safeParse({ url: 'https://example.com' }).success).toBe(false);
  });
});
