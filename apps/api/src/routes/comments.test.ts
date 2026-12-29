import { CommentThreadResponse, ListCommentsResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { appWithFeatures, bearer, call } from '../../test/support/api.ts';
import { storyResult } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { projectWithBuild } from '../../test/support/review.ts';
import { signIn, withCookie } from '../../test/support/session.ts';

const github = createRecordingGitHub(['octocat']);
const on = appWithFeatures({ comments: true }, { github });

/** Sends JSON with a session cookie from the review UI, to the app with comments on. */
async function send(
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown,
  app = on,
): Promise<{ status: number; body: unknown }> {
  const json = body === undefined ? {} : { body: JSON.stringify(body) };
  const response = await call(path, { method, headers, ...json }, app);
  return { status: response.status, body: await response.json() };
}

async function setup() {
  const { token, snapshots } = await projectWithBuild([storyResult('button')]);
  const path = `/api/snapshots/${snapshots[0]?.id ?? ''}/comments`;
  const counts = `/api/builds/${snapshots[0]?.buildId ?? ''}/comments`;
  const headers = withCookie((await signIn('octocat')).cookie);
  return { token, path, counts, headers };
}

describe('the comments routes', () => {
  it('open a thread, answer it, change a comment, resolve it and list it', async () => {
    const { path, headers } = await setup();

    const opened = await send('POST', path, headers, { body: '  Too low ' });
    expect(opened.status).toBe(201);
    const { thread } = CommentThreadResponse.parse(opened.body);
    expect(thread.comments).toMatchObject([{ kind: 'comment', body: 'Too low' }]);

    const comment = `/api/comments/${thread.id}`;
    const answered = await send('POST', `${comment}/replies`, headers, { body: 'Fixed' });
    const edited = await send('PATCH', comment, headers, { body: 'Too high' });
    const resolved = await send('PUT', `${comment}/resolved`, headers, { resolved: true });

    expect([answered.status, edited.status, resolved.status]).toEqual([201, 200, 200]);
    const listed = await send('GET', path, headers);
    expect(ListCommentsResponse.parse(listed.body).threads).toMatchObject([
      { id: thread.id, resolvedBy: 'octocat', comments: [{ body: 'Too high' }, { body: 'Fixed' }] },
    ]);
  });

  it('answer 400 for a bad body, 403 outside the org and 401 for a project token', async () => {
    const { token, path, headers } = await setup();
    const outsider = withCookie((await signIn('outsider')).cookie);

    expect((await send('POST', path, headers, { body: ' ' })).status).toBe(400);
    expect((await send('POST', path, headers, { body: 'x'.repeat(4001) })).status).toBe(400);
    expect((await send('GET', path, outsider)).status).toBe(403);
    expect((await send('POST', path, outsider, { body: 'x' })).status).toBe(403);
    expect((await send('GET', path, bearer(token))).status).toBe(401);
    expect((await send('POST', path, { cookie: headers.cookie }, { body: 'x' })).status).toBe(403);
  });

  it('do not exist while comments are off, and neither does a reason', async () => {
    const { path, counts, headers } = await setup();
    const off = appWithFeatures({ comments: false }, { github });
    const requests: [string, string, unknown?][] = [
      ['GET', path],
      ['GET', counts],
      ['POST', path, { body: 'x' }],
      ['POST', '/api/comments/c/replies', { body: 'x' }],
      ['PATCH', '/api/comments/c', { body: 'x' }],
      ['PUT', '/api/comments/c/resolved', { resolved: true }],
      ['POST', path.replace(/comments$/, 'review'), { decision: 'deny', reason: 'x' }],
    ];

    for (const [method, to, body] of requests) {
      const answer = await send(method, to, headers, body, off);
      expect([to, answer.status]).toEqual([to, 404]);
      expect(answer.body).toMatchObject({
        error: { message: 'the comments feature is turned off on this server' },
      });
    }
  });
});

describe('the counts of a build', () => {
  it('are read by a reviewer of a build', async () => {
    const { path, counts, headers } = await setup();
    await send('POST', path, headers, { body: 'Too low' });

    const counted = await send('GET', counts, headers);

    const snapshotId = path.split('/')[3];
    expect(counted).toEqual({
      status: 200,
      body: { snapshots: [{ snapshotId, comments: 1, unresolved: 1 }] },
    });
  });
});
