/** Slack's words for a webhook it no longer has. */
const unknownToSlack = [
  'no_service',
  'no_service_id',
  'invalid_token',
  'no_active_hooks',
  'no_team',
  'team_disabled',
];

const slackTexts: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    unknownToSlack.map((word) => [
      word,
      'Slack no longer knows this webhook. Remove it and add a new one.',
    ]),
  ),
  channel_is_archived: 'The channel is archived or gone.',
  channel_not_found: 'The channel is archived or gone.',
  action_prohibited: 'Slack does not allow this app to post there.',
  posting_to_general_channel_denied: 'Slack does not allow this app to post there.',
};

/**
 * What the outcome of a delivery is stored as when Slack answered `body`, one of the words it
 * refuses a message with, or null for any other answer.
 */
export function slackRefusal(body: string): string | null {
  return Object.hasOwn(slackTexts, body) ? `slack_${body}` : null;
}

const texts: Readonly<Record<string, string>> = {
  redirect: 'The server redirected. Use the final address.',
  timeout: 'No answer within 5 seconds.',
  network: 'The server could not be reached.',
  bad_url: 'This address is not allowed any more.',
  ...Object.fromEntries(Object.entries(slackTexts).map(([word, text]) => [`slack_${word}`, text])),
};

/** Why a delivery failed, in words, from the code it was stored with. */
export function deliveryErrorText(code: string): string {
  const [, status] = /^http_(\d+)$/.exec(code) ?? [];
  if (status !== undefined) return `The server answered ${status}.`;
  return texts[code] ?? 'The message could not be sent.';
}

/** As `deliveryErrorText`, for somebody who is adding the webhook right now. */
export function newWebhookErrorText(code: string): string {
  return unknownToSlack.some((word) => code === `slack_${word}`)
    ? 'Slack does not know this webhook. Copy its URL again.'
    : deliveryErrorText(code);
}

/** Whether the same message may go through later: the receiver was away or busy, and did not refuse. */
export function mayPassLater(code: string): boolean {
  return ['timeout', 'network', 'http_429'].includes(code) || /^http_5\d\d$/.test(code);
}
