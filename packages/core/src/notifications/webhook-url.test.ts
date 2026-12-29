import { describe, expect, it } from 'vitest';

import { maskWebhookUrl, webhookUrlProblem } from './webhook-url.ts';

const publicUrl = 'https://targus.example.org';
const problemOf = (url: string, kind: 'slack' | 'generic' = 'generic') =>
  webhookUrlProblem(kind, url, publicUrl);

describe('webhookUrlProblem', () => {
  it.each([
    'https://hook.example.com/targus?key=1',
    'https://EXAMPLE.com:443/a',
    'https://example.com./a',
  ])('allows %s', (url) => {
    expect(problemOf(url)).toBeNull();
  });

  it.each([
    ['not an address', 'This is not a web address.'],
    ['http://example.com/', 'The address must start with https://.'],
    ['file:///etc/passwd', 'The address must start with https://.'],
    ['https://user:secret@example.com/', 'The address must not contain a user name or password.'],
    ['https://user@example.com/', 'The address must not contain a user name or password.'],
    ['https://example.com:8443/', 'The address must use the standard port, 443.'],
    ['https://10.0.0.1/', 'The address must have a name, not an IP address.'],
    ['https://2130706433/', 'The address must have a name, not an IP address.'],
    ['https://0x7f.1/', 'The address must have a name, not an IP address.'],
    ['https://127。0。0。1/', 'The address must have a name, not an IP address.'],
    ['https://127.0.0.1./', 'The address must have a name, not an IP address.'],
    ['https://[::1]/', 'The address must have a name, not an IP address.'],
    ['https://intranet/', 'The address must be reachable from the internet.'],
    ['https://localhost/', 'The address must be reachable from the internet.'],
    ['https://localhost./', 'The address must be reachable from the internet.'],
    ['https://a.localhost/', 'The address must be reachable from the internet.'],
    ['https://printer.local/', 'The address must be reachable from the internet.'],
    ['https://a.internal./x', 'The address must be reachable from the internet.'],
    ['https://nas.home.arpa/', 'The address must be reachable from the internet.'],
    ['https://Targus.example.org/api', 'The address must not be targus itself.'],
    ['https://targus.example.org./api', 'The address must not be targus itself.'],
  ])('refuses %s', (url, problem) => {
    expect(problemOf(url)).toBe(problem);
    expect(problemOf(url, 'slack')).toBe(problem);
  });
});

describe('webhookUrlProblem for Slack', () => {
  it('allows only an incoming webhook', () => {
    const start = 'https://hooks.slack.com/services/';
    const notOne = `A Slack webhook starts with ${start}.`;

    expect(problemOf(`${start}T000/B000/XXXXa1B2`, 'slack')).toBeNull();
    expect(problemOf(start, 'slack')).toBe(notOne);
    expect(problemOf(`${start}T000/B000`, 'slack')).toBe(notOne);
    expect(problemOf(`${start}T000/B000/`, 'slack')).toBe(notOne);
    expect(problemOf(`${start}T000/B000/X?a=b`, 'slack')).toBe(notOne);
    expect(problemOf(`${start}../api/x/y`, 'slack')).toBe(notOne);
    expect(problemOf('https://hooks.slack.com.evil.example/services/a/b/c', 'slack')).toBe(notOne);
    expect(problemOf('https://example.com/services/a/b/c', 'slack')).toBe(notOne);
  });

  it.each(['triggers', 'workflows'])('says what is wrong with a Slack link to %s', (path) => {
    expect(problemOf(`https://hooks.slack.com/${path}/T000/1/abc`, 'slack')).toBe(
      'That is a Slack workflow link. targus needs an incoming webhook, which starts with https://hooks.slack.com/services/.',
    );
  });
});

describe('maskWebhookUrl', () => {
  it('leaves the end of a Slack address, and the host of one that has no more', () => {
    expect(maskWebhookUrl('slack', 'https://hooks.slack.com/services/T000/B000/XXXXa1B2')).toBe(
      'hooks.slack.com/services/…a1B2',
    );
    expect(maskWebhookUrl('generic', 'https://hook.example.com/')).toBe('hook.example.com');
    expect(maskWebhookUrl('generic', 'broken')).toBe('');
  });

  it('tells two addresses on one host apart, unless that would give too much away', () => {
    expect(maskWebhookUrl('generic', 'https://hook.example.com/targus/team-a')).toBe(
      'hook.example.com/…am-a',
    );
    expect(maskWebhookUrl('generic', 'https://hook.example.com/targus?key=1234')).toBe(
      'hook.example.com/…1234',
    );
    expect(maskWebhookUrl('generic', 'https://hook.example.com/secret')).toBe('hook.example.com/…');
  });
});
