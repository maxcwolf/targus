import {
  ListQuarantineResponse,
  ListSnapshotsResponse,
  QuarantineResponse,
  StoryFlakiness,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { bearer, call } from '../../test/support/api.ts';
import { storyResult } from '../../test/support/fixtures.ts';
import { getAsReviewer, projectWithBuild, reviewApp } from '../../test/support/review.ts';
import { signIn, withCookie } from '../../test/support/session.ts';

type Headers = Record<string, string>;

/** Sends JSON with a session cookie from the review UI. */
async function send(method: string, path: string, headers: Headers, body?: unknown) {
  const json = body === undefined ? {} : { body: JSON.stringify(body) };
  const response = await call(path, { method, headers, ...json }, reviewApp);
  return { status: response.status, body: await response.json() };
}

async function setup() {
  const { token, project, buildId, snapshots } = await projectWithBuild([storyResult('clock')]);
  const snapshot = `/api/snapshots/${snapshots[0]?.id ?? ''}`;
  const { cookie } = await signIn('octocat');
  return { token, project, buildId, snapshot, cookie, headers: withCookie(cookie) };
}

describe('the quarantine routes', () => {
  it('quarantine a story, list it, show it on its snapshot and release it', async () => {
    const { project, buildId, snapshot, cookie, headers } = await setup();
    const reason = { reason: ' Shows the time ' };

    const put = await send('PUT', `${snapshot}/quarantine`, headers, reason);

    expect(put.status).toBe(200);
    const answer = QuarantineResponse.parse(put.body);
    expect(answer).toMatchObject({
      build: { id: buildId, status: 'passed' },
      counts: { quarantined: 1, new: 0 },
      quarantine: { reason: 'Shows the time', by: { login: 'octocat' } },
    });
    const list = await send('GET', `/api/projects/${project.id}/quarantine`, headers);
    const { stories } = ListQuarantineResponse.parse(list.body);
    expect(stories).toMatchObject([
      {
        platform: 'ios',
        storyId: 'clock',
        variants: ['default'],
        latest: { state: 'new', build: { id: buildId } },
      },
    ]);
    const shown = await getAsReviewer(`/api/builds/${buildId}/snapshots`, cookie);
    const { snapshots } = ListSnapshotsResponse.parse(await shown.json());
    expect(snapshots[0]?.quarantine).toEqual(answer.quarantine);

    const released = await send('DELETE', `${snapshot}/quarantine`, headers);

    expect(QuarantineResponse.parse(released.body)).toMatchObject({
      build: { status: 'pending' },
      quarantine: null,
    });
    const after = await send('GET', `/api/projects/${project.id}/quarantine`, headers);
    expect(after.body).toEqual({ stories: [] });
  });

  it('say how steady the story was', async () => {
    const { snapshot, headers } = await setup();

    const { body } = await send('GET', `${snapshot}/flakiness`, headers);

    expect(StoryFlakiness.parse(body)).toEqual({
      captures: 1,
      differed: 0,
      steady: 1,
      unstable: 0,
      returned: 0,
      scattered: 0,
    });
  });
});

describe('the refusals of the quarantine routes', () => {
  it('answer 400 without a reason, 403 outside the org, 401 for a token and 404 for nothing', async () => {
    const { token, project, snapshot, headers } = await setup();
    const outsider = withCookie((await signIn('outsider')).cookie);
    const put = `${snapshot}/quarantine`;
    const list = `/api/projects/${project.id}/quarantine`;
    const status = async (method: string, path: string, by: Headers, body?: unknown) =>
      (await send(method, path, by, body)).status;

    expect(await status('PUT', put, headers, { reason: ' ' })).toBe(400);
    expect(await status('PUT', put, headers, {})).toBe(400);
    expect(await status('PUT', put, outsider, { reason: 'x' })).toBe(403);
    expect(await status('DELETE', put, outsider)).toBe(403);
    expect(await status('GET', list, outsider)).toBe(403);
    expect(await status('GET', `${snapshot}/flakiness`, outsider)).toBe(403);
    expect(await status('PUT', put, bearer(token), { reason: 'x' })).toBe(401);
    expect(await status('GET', list, bearer(token))).toBe(401);
    expect(await status('DELETE', '/api/snapshots/none/quarantine', headers)).toBe(404);
    expect(await status('GET', '/api/projects/none/quarantine', headers)).toBe(404);
    // A page of another origin cannot write with the reviewer's cookie (ADR 0015).
    expect(await status('PUT', put, { cookie: headers.cookie }, { reason: 'x' })).toBe(403);
  });
});
