import { createFakeClock } from '@targus/core';
import { beforeAll, describe, expect, it } from 'vitest';

import { generatePrivateKeyPem } from '../../test/support/github-stub.ts';
import { NoopGitHubClient, OctokitGitHubClient } from './github-client.adapter.ts';
import { InstallationTokenCache } from './installation-token-cache.ts';

// The comment on a pull request, and whether the App may write it.

let privateKey = '';

beforeAll(async () => {
  privateKey = await generatePrivateKeyPem();
});

const clientOn = (fetchImpl: typeof fetch) =>
  new OctokitGitHubClient(
    { appId: '123', privateKey },
    fetchImpl,
    new InstallationTokenCache(createFakeClock()),
  );

type Answer = Response | Error;

/**
 * GitHub with the comments `comments` on pull request 7. `refusals` answers the first calls that are
 * not about tokens, in order. Tokens are numbered, and every call is kept with the token it had.
 */
function pullRequest(
  comments: { id: number; body: string; app: number | null }[] = [],
  refusals: Answer[] = [],
) {
  const calls: string[] = [];
  let tokens = 0;
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname, search } = new URL(request.url);
    if (pathname.endsWith('/access_tokens')) {
      tokens += 1;
      const token = { token: `t${String(tokens)}`, expires_at: '2099-01-01T00:00:00Z' };
      return Response.json(token, { status: 201 });
    }
    const token = request.headers.get('authorization')?.replace('token ', '') ?? '';
    calls.push(`${request.method} ${pathname}${search} ${token}`);
    const refusal = refusals.shift();
    if (refusal instanceof Error) throw refusal;
    if (refusal !== undefined) return refusal;
    if (request.method === 'GET') {
      const shown = comments.map(({ app, ...comment }) => ({
        ...comment,
        performed_via_github_app: app === null ? null : { id: app },
      }));
      return Response.json(shown);
    }
    const { body } = await request.json<{ body: string }>();
    if (request.method === 'POST') {
      comments.push({ id: 900, body, app: 123 });
      return Response.json({ id: 900 }, { status: 201 });
    }
    const comment = comments.find(({ id }) => pathname.endsWith(`/${String(id)}`));
    if (comment === undefined) return Response.json({ message: 'Not Found' }, { status: 404 });
    comment.body = body;
    return Response.json({ id: comment.id });
  };
  const target = { installationId: 42, repo: 'example-org/example-app' };
  const client = clientOn(fetchImpl);
  const put = (id: number | null, body = '<!-- m -->new') =>
    client.putPullRequestComment(target, 7, { id, marker: '<!-- m -->', body });
  return { comments, calls, put };
}

const refused = (status: number, headers: HeadersInit = {}) =>
  Response.json({ message: 'no' }, { status, headers });

const issue = '/repos/example-org/example-app/issues';

describe('OctokitGitHubClient.putPullRequestComment', () => {
  it('adds a comment when there is none, and then writes over it', async () => {
    const { comments, calls, put } = pullRequest();

    expect(await put(null)).toEqual({ id: 900 });
    expect(await put(900, '<!-- m -->newer')).toEqual({ id: 900 });

    expect(comments).toEqual([{ id: 900, body: '<!-- m -->newer', app: 123 }]);
    expect(calls).toEqual([
      `GET ${issue}/7/comments?per_page=100 t1`,
      `POST ${issue}/7/comments t1`,
      `PATCH ${issue}/comments/900 t1`,
    ]);
  });

  it('finds its own comment again when the id was lost, and nobody else’s', async () => {
    const others = [
      { id: 1, body: '<!-- m -->copied by a person', app: null },
      { id: 2, body: '<!-- m -->of another app', app: 5 },
      { id: 3, body: 'quotes <!-- m -->', app: 123 },
    ];
    const { comments, put } = pullRequest([...others, { id: 4, body: '<!-- m -->old', app: 123 }]);

    expect(await put(null)).toEqual({ id: 4 });
    expect(comments).toEqual([...others, { id: 4, body: '<!-- m -->new', app: 123 }]);
  });

  it('writes a new comment when somebody deleted the old one', async () => {
    const { comments, put } = pullRequest([{ id: 8, body: 'Looks good', app: null }]);

    expect(await put(4)).toEqual({ id: 900 });
    expect(comments).toHaveLength(2);
  });

  it('tries a refusal once more with a new token, which may have the new permission', async () => {
    const accepted = pullRequest([], [refused(403)]);
    expect(await accepted.put(null)).toEqual({ id: 900 });
    expect(accepted.calls.map((call) => call.split(' ').at(-1))).toEqual(['t1', 't2', 't2']);

    const never = pullRequest([], [refused(403), refused(403)]);
    await expect(never.put(null)).rejects.toMatchObject({ status: 403 });
  });

  it('says 429 for the 403 of a rate limit, and passes other failures on', async () => {
    for (const headers of [{ 'retry-after': '60' }, { 'x-ratelimit-remaining': '0' }]) {
      const { calls, put } = pullRequest([], [refused(403, headers)]);
      await expect(put(null)).rejects.toMatchObject({ status: 429 });
      expect(calls).toHaveLength(1);
    }
    const down = pullRequest([{ id: 4, body: '', app: 123 }], [refused(502)]);
    await expect(down.put(4)).rejects.toMatchObject({ status: 502 });
  });
});

/** GitHub, where the App is installed as `installation` says and asks for `pull_requests: asked`. */
function installed(installation: Response, asked?: string) {
  const paths: string[] = [];
  const client = clientOn((input, init) => {
    const { pathname } = new URL(new Request(input, init).url);
    paths.push(pathname);
    if (pathname !== '/app') return Promise.resolve(installation);
    return Promise.resolve(Response.json({ permissions: { pull_requests: asked } }));
  });
  return { paths, access: () => client.commentAccess('example-org/example-app') };
}

const settingsUrl = 'https://github.com/organizations/example-org/settings/installations/42';
const installation = (pullRequests?: string, suspendedAt: string | null = null) =>
  Response.json({
    html_url: settingsUrl,
    suspended_at: suspendedAt,
    permissions: { pull_requests: pullRequests },
  });

describe('OctokitGitHubClient.commentAccess', () => {
  it('is ready when the installation may write to pull requests', async () => {
    const { access, paths } = installed(installation('write'));

    expect(await access()).toEqual({ status: 'ready', settingsUrl: null });
    expect(paths).toEqual(['/repos/example-org/example-app/installation']);
  });

  it('tells a permission nobody accepted yet from one the App does not ask for', async () => {
    expect(await installed(installation('read'), 'write').access()).toEqual({
      status: 'not_accepted',
      settingsUrl,
    });
    expect(await installed(installation(), 'read').access()).toEqual({
      status: 'not_requested',
      settingsUrl: null,
    });
  });

  it('has no access where the App is not installed or was suspended', async () => {
    expect(await installed(refused(404)).access()).toEqual({
      status: 'no_access',
      settingsUrl: null,
    });
    const suspended = installation('write', '2026-01-01T00:00:00Z');
    expect(await installed(suspended).access()).toEqual({ status: 'no_access', settingsUrl });
    await expect(installed(refused(500)).access()).rejects.toMatchObject({ status: 500 });
  });
});

describe('NoopGitHubClient', () => {
  it('writes no comment, and says why', async () => {
    const client = new NoopGitHubClient();

    expect(await client.commentAccess()).toEqual({ status: 'not_configured', settingsUrl: null });
    expect(await client.putPullRequestComment()).toEqual({ id: 0 });
  });
});
