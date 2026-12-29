import { describe, expect, it } from 'vitest';

import {
  deliveryErrorText,
  mayPassLater,
  newWebhookErrorText,
  slackRefusal,
} from './delivery-text.ts';

describe('slackRefusal', () => {
  it('knows the words Slack refuses a message with, and no other text', () => {
    expect(slackRefusal('no_service')).toBe('slack_no_service');
    expect(slackRefusal('ok')).toBeNull();
    expect(slackRefusal('toString')).toBeNull();
  });
});

describe('deliveryErrorText', () => {
  it.each([
    ['slack_no_service', 'Slack no longer knows this webhook. Remove it and add a new one.'],
    ['slack_channel_is_archived', 'The channel is archived or gone.'],
    ['slack_action_prohibited', 'Slack does not allow this app to post there.'],
    ['http_418', 'The server answered 418.'],
    ['redirect', 'The server redirected. Use the final address.'],
    ['timeout', 'No answer within 5 seconds.'],
    ['network', 'The server could not be reached.'],
    ['bad_url', 'This address is not allowed any more.'],
    ['something_new', 'The message could not be sent.'],
  ])('puts %s in words', (code, text) => {
    expect(deliveryErrorText(code)).toBe(text);
  });

  it('asks to copy the address again while it is being added', () => {
    expect(newWebhookErrorText('slack_invalid_token')).toBe(
      'Slack does not know this webhook. Copy its URL again.',
    );
    expect(newWebhookErrorText('timeout')).toBe('No answer within 5 seconds.');
  });
});

describe('mayPassLater', () => {
  it('is true when the receiver was away or busy', () => {
    const codes = ['timeout', 'network', 'http_429', 'http_503'];
    expect(codes.every(mayPassLater)).toBe(true);
    const final = ['http_404', 'redirect', 'bad_url', 'slack_no_service', 'http_5'];
    expect(final.some(mayPassLater)).toBe(false);
  });
});
