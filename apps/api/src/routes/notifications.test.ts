import {
  CreateWebhookResponse,
  GetCommentAccessResponse,
  GetNotificationsResponse,
  maxWebhooks,
  WebhookResponse,
  type CommentAccessAnswer,
  type RepoPermission,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { appWith, call, createTestProject, uniqueOrg } from '../../test/support/api.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { createCapturingLogger, fakeObservability } from '../../test/support/logs.ts';
import { signIn, withCookie } from '../../test/support/session.ts';
import { createRecordingSender } from '../../test/support/webhook-sender.ts';
import { hookUrl, slackUrl } from '../../test/support/webhooks.ts';

let installations = 9300;

/** A project `octocat` can do `permission` in, and a function that sends requests about it. */
async function world(
  options: { permission?: RepoPermission; commentAccess?: CommentAccessAnswer | Error } = {},
) {
  installations += 1;
  const { permission = 'write', commentAccess } = options;
  const org = uniqueOrg('hooks');
  const { project } = await createTestProject(installations, org);
  const github = createRecordingGitHub(
    { [org]: ['octocat'] },
    {
      permissions: { [project.repo]: { octocat: permission } },
      ...(commentAccess !== undefined && { commentAccess }),
    },
  );
  const webhookSender = createRecordingSender();
  const logger = createCapturingLogger();
  const app = appWith({ github, webhookSender }, fakeObservability(logger));
  const { cookie } = await signIn('octocat');
  const send = (method: string, path: string, body?: unknown, projectId = project.id) =>
    call(
      `/api/projects/${projectId}${path}`,
      {
        method,
        headers: { ...withCookie(cookie), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      app,
    );
  return { project, send, webhookSender, logger };
}

type World = Awaited<ReturnType<typeof world>>;

const generic = {
  kind: 'generic',
  name: 'Our bot',
  url: hookUrl,
  events: ['build.needs_review', 'build.failed'],
};
const slack = { ...generic, kind: 'slack', name: '#design', url: slackUrl };

async function add({ send }: World, webhook: unknown = generic): Promise<CreateWebhookResponse> {
  const response = await send('POST', '/webhooks', webhook);
  expect(response.status).toBe(201);
  return CreateWebhookResponse.parse(await response.json());
}

const read = async ({ send }: World) =>
  GetNotificationsResponse.parse(await (await send('GET', '/notifications')).json());

/** The message of a refused request, with its status in front. */
async function refusal(response: Response): Promise<string> {
  const { error } = await response.json<{ error: { message: string } }>();
  return `${String(response.status)} ${error.message}`;
}

describe('adding a webhook', () => {
  it('shows the secret of a generic one once, and its address only in part', async () => {
    const here = await world();

    const { webhook, secret } = await add(here, { ...generic, url: `${hookUrl}/very-secret` });

    expect(secret).toMatch(/^whsec_/);
    expect(webhook).toMatchObject({ name: 'Our bot', createdBy: 'octocat', lastDelivery: null });
    const listed = await (await here.send('GET', '/notifications')).text();
    expect(listed).toContain('hook.example.com');
    for (const hidden of [secret ?? '', 'very-secret']) expect(listed).not.toContain(hidden);
    expect(here.webhookSender.messages).toEqual([]);
  });

  it('tries a Slack one first, and does not store it when Slack refuses', async () => {
    const here = await world();
    here.webhookSender.failWith.push('slack_no_service');

    expect(await refusal(await here.send('POST', '/webhooks', slack))).toBe(
      '400 Slack does not know this webhook. Copy its URL again.',
    );
    expect((await read(here)).webhooks).toEqual([]);

    const { webhook, secret } = await add(here, slack);
    expect(secret).toBeNull();
    expect(webhook.lastDelivery).toMatchObject({ ok: true, code: null });
    expect(here.webhookSender.messages).toHaveLength(2);
  });

  it('refuses an address targus must not call, and more than the most webhooks', async () => {
    const here = await world();
    const wrong = [
      { ...slack, url: 'https://example.com/services/T/B/X' },
      { ...generic, url: 'http://hook.example.com/' },
      { ...generic, url: 'https://127.0.0.1/' },
      { ...generic, url: 'https://metadata.internal/' },
      { ...generic, events: [] },
    ];
    for (const webhook of wrong) {
      expect((await here.send('POST', '/webhooks', webhook)).status).toBe(400);
    }

    const many = Array.from({ length: maxWebhooks + 3 }, () =>
      here.send('POST', '/webhooks', generic),
    );
    const statuses = (await Promise.all(many)).map(({ status }) => status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(maxWebhooks);
    expect(await refusal(await here.send('POST', '/webhooks', slack))).toMatch(/^409 .*Remove/);
    expect(here.webhookSender.messages).toEqual([]);
  });
});

describe('changing a webhook', () => {
  it('changes its name and events, never its address, and removes it', async () => {
    const here = await world();
    const { webhook } = await add(here);
    const path = `/webhooks/${webhook.id}`;

    const patched = await here.send('PATCH', path, { events: ['comment.added'], name: 'Bot 2' });
    const changed = { ...webhook, name: 'Bot 2', events: ['comment.added'] };
    expect(WebhookResponse.parse(await patched.json()).webhook).toEqual(changed);
    expect((await here.send('PATCH', path, { url: 'https://example.com/' })).status).toBe(400);

    expect((await here.send('DELETE', path)).status).toBe(204);
    expect((await here.send('DELETE', path)).status).toBe(404);
    expect((await here.send('PATCH', path, { name: 'Gone' })).status).toBe(404);
    expect((await read(here)).webhooks).toEqual([]);
  });

  it('sends a test message, and says how it went', async () => {
    const here = await world();
    const { webhook } = await add(here);
    const test = async () => {
      const response = await here.send('POST', `/webhooks/${webhook.id}/test`);
      return WebhookResponse.parse(await response.json()).webhook.lastDelivery;
    };
    here.webhookSender.failWith.push('http_500');

    expect(await test()).toMatchObject({ ok: false, code: 'http_500' });
    expect(await test()).toMatchObject({ ok: true, code: null });
    expect(JSON.parse(here.webhookSender.messages[0]?.body ?? '')).toMatchObject({
      type: 'webhook.test',
      data: { project: { id: here.project.id } },
    });
  });
});

describe('who may do so', () => {
  it('lets a member without push access read, and nothing else', async () => {
    const here = await world({ permission: 'read' });

    expect((await here.send('GET', '/notifications')).status).toBe(200);
    for (const [method, path, body] of [
      ['POST', '/webhooks', generic],
      ['PATCH', '/webhooks/w', { name: 'x' }],
      ['DELETE', '/webhooks/w'],
      ['POST', '/webhooks/w/test'],
    ] as const) {
      expect((await here.send(method, path, body)).status).toBe(403);
    }
    expect(here.webhookSender.messages).toEqual([]);
  });

  it('keeps out of a project of another org, and does not find the webhook of another project', async () => {
    const [here, there] = [await world(), await world()];
    const { webhook } = await add(there);

    expect((await here.send('GET', '/notifications', undefined, there.project.id)).status).toBe(
      403,
    );
    expect((await here.send('POST', '/webhooks', generic, there.project.id)).status).toBe(403);
    expect((await here.send('POST', `/webhooks/${webhook.id}/test`)).status).toBe(404);
    expect((await here.send('PATCH', `/webhooks/${webhook.id}`, { name: 'x' })).status).toBe(404);
    expect((await here.send('DELETE', `/webhooks/${webhook.id}`)).status).toBe(404);
    expect((await read(there)).webhooks).toHaveLength(1);
  });

  it('writes no address and no secret to the log', async () => {
    const here = await world();
    const { secret } = await add(here);
    here.webhookSender.failWith.push('network');
    await here.send('POST', '/webhooks', slack);
    await here.send('POST', '/webhooks', { ...generic, url: 'http://hook.example.com/secret' });

    const lines = here.logger.lines.join('\n');
    for (const hidden of [secret ?? '', 'hook.example.com', 'hooks.slack.com', 'whsec_']) {
      expect(lines).not.toContain(hidden);
    }
  });
});

describe('whether targus can comment on pull requests', () => {
  const access = async ({ send }: World) =>
    GetCommentAccessResponse.parse(
      await (await send('GET', '/notifications/comment-access')).json(),
    );

  it('passes on what GitHub says, with where to change it', async () => {
    const settingsUrl = 'https://github.test/settings/installations/1';
    const waiting = await world({ commentAccess: { status: 'not_accepted', settingsUrl } });

    expect(await access(await world())).toEqual({ status: 'ready', settingsUrl: null });
    expect(await access(waiting)).toEqual({ status: 'not_accepted', settingsUrl });
    const { project } = waiting;
    const foreign = await (
      await world()
    ).send('GET', '/notifications/comment-access', undefined, project.id);
    expect(foreign.status).toBe(403);
  });

  it('is unknown when GitHub does not answer, which the webhooks do not wait for', async () => {
    const here = await world({ commentAccess: new Error('GitHub is down') });
    await add(here);

    expect(await access(here)).toEqual({ status: 'unknown', settingsUrl: null });
    expect(here.logger.entries.at(-1)?.warnings).toMatchObject([
      { event: 'comment_access_unchecked', reason: 'GitHub is down' },
    ]);
    expect((await read(here)).webhooks).toHaveLength(1);
    expect(here.logger.entries.at(-1)?.warnings ?? []).toEqual([]);
  });
});
