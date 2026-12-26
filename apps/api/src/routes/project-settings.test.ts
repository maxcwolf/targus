import {
  CreateProjectTokenResponse,
  defaultMaxDiffPixels,
  GetProjectResponse,
  ListProjectTokensResponse,
  type GitHubClient,
  type RepoPermission,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import {
  adminToken,
  appWith,
  bearer,
  call,
  createTestProject,
  postJson,
  uniqueOrg,
} from '../../test/support/api.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signIn, withCookie } from '../../test/support/session.ts';

let installations = 7100;

/**
 * A project of an org of its own that `octocat` is in, able to do `permission` with its
 * repository (or unable to have GitHub say so), and a function that sends requests about it as `octocat`.
 */
async function world(permission: RepoPermission | 'unreachable' = 'write') {
  installations += 1;
  const org = uniqueOrg('settings');
  const { project, token } = await createTestProject(installations, org);
  const unreachable = permission === 'unreachable';
  const recording = createRecordingGitHub(
    { [org]: ['octocat'] },
    unreachable ? {} : { permissions: { [project.repo]: { octocat: permission } } },
  );
  const github: GitHubClient = unreachable
    ? { ...recording, repoPermissions: () => Promise.reject(new Error('GitHub is down')) }
    : recording;
  const app = appWith({ github });
  const { cookie, user } = await signIn('octocat');
  const send = (method: string, path = '', body?: unknown, as = cookie) =>
    call(
      `/api/projects/${project.id}${path}`,
      {
        method,
        headers: { ...withCookie(as), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      app,
    );
  return { org, project, token, app, send, user };
}

/** The status a project token gets from the CI's first request. */
const tokenStatus = async (token: string) =>
  (await call('/api/projects/current', { headers: bearer(token) })).status;

describe('GET and PATCH /api/projects/:id', () => {
  it('answers the settings and changes the ones it is given', async () => {
    const { project, send } = await world();

    const before = GetProjectResponse.parse(await (await send('GET')).json()).project;
    expect(before).toMatchObject({ ...project, maxDiffPixels: null, prComments: false });

    const patched = await send('PATCH', '', { name: 'Shop', maxDiffPixels: 12, prComments: true });
    expect(patched.status).toBe(200);
    const after = { ...before, name: 'Shop', maxDiffPixels: 12, prComments: true };
    expect(GetProjectResponse.parse(await patched.json()).project).toEqual(after);

    await send('PATCH', '', { defaultBranch: 'trunk', maxDiffPixels: null });
    const last = GetProjectResponse.parse(await (await send('GET')).json()).project;
    expect(last).toEqual({ ...after, defaultBranch: 'trunk', maxDiffPixels: null });
  });

  it('says what an unset pixel limit means, and that this member may change things', async () => {
    const { send } = await world();

    const read = GetProjectResponse.parse(await (await send('GET')).json());
    const changed = GetProjectResponse.parse(
      await (await send('PATCH', '', { maxDiffPixels: 5 })).json(),
    );

    const about = { defaultMaxDiffPixels, readOnlyReason: null };
    expect(read).toMatchObject({ ...about, project: { maxDiffPixels: null } });
    expect(changed).toMatchObject({ ...about, project: { maxDiffPixels: 5 } });
  });

  it('answers 400 for a body with nothing or something unknown to change', async () => {
    const { send } = await world();

    const branch = { defaultBranch: 'refs/heads/main' };
    for (const body of [{}, { repo: 'other/app' }, { maxDiffPixels: -1 }, { name: ' ' }, branch]) {
      expect((await send('PATCH', '', body)).status).toBe(400);
    }
  });
});

describe('/api/projects/:id/tokens', () => {
  it('makes a token that works next to the others, and shows it only once', async () => {
    const { token: first, send, user } = await world();

    const response = await send('POST', '/tokens', { name: 'Release CI' });
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const { token, projectToken } = CreateProjectTokenResponse.parse(await response.json());
    expect(projectToken).toMatchObject({
      name: 'Release CI',
      hint: token.slice(-4),
      createdBy: user.login,
      revokedAt: null,
    });
    expect([await tokenStatus(first), await tokenStatus(token)]).toEqual([200, 200]);

    const listed = await (await send('GET', '/tokens')).text();
    expect(listed).not.toContain(token);
    const { tokens } = ListProjectTokensResponse.parse(JSON.parse(listed));
    expect(tokens).toHaveLength(2);
    // The worker's clock runs, so the one use above is recorded.
    expect(tokens.find(({ id }) => id === projectToken.id)?.lastUsedAt).not.toBeNull();
  });

  it('revokes a token at once, more than once, and keeps it in the list', async () => {
    const { token, send } = await world();
    const [created] = ListProjectTokensResponse.parse(
      await (await send('GET', '/tokens')).json(),
    ).tokens;

    expect((await send('DELETE', `/tokens/${created?.id ?? ''}`)).status).toBe(204);
    expect(await tokenStatus(token)).toBe(401);
    expect((await send('DELETE', `/tokens/${created?.id ?? ''}`)).status).toBe(204);
    const { tokens } = ListProjectTokensResponse.parse(await (await send('GET', '/tokens')).json());
    expect(tokens[0]?.revokedAt).not.toBeNull();
  });

  it('does not reach a token of another project, though the reviewer may change both', async () => {
    const mine = await world();
    const other = await world();
    const { tokens } = ListProjectTokensResponse.parse(
      await (await other.send('GET', '/tokens')).json(),
    );

    const response = await mine.send('DELETE', `/tokens/${tokens[0]?.id ?? ''}`);

    expect(response.status).toBe(404);
    expect(await tokenStatus(other.token)).toBe(200);
  });
});

describe('DELETE /api/projects/:id', () => {
  it('needs the repository typed out, then removes the project and its tokens', async () => {
    const { project, token, send } = await world();

    expect((await send('DELETE', '', { repo: 'wrong/app' })).status).toBe(400);
    expect((await send('DELETE')).status).toBe(400);
    expect((await send('GET')).status).toBe(200);

    expect((await send('DELETE', '', { repo: project.repo })).status).toBe(204);
    expect((await send('GET')).status).toBe(404);
    expect((await send('GET', '/builds')).status).toBe(404);
    expect(await tokenStatus(token)).toBe(401);
  });

  it('lets the repository have a new project', async () => {
    const { org, project, send } = await world();
    await send('DELETE', '', { repo: project.repo });

    const again = await postJson('/api/admin/projects', adminToken, {
      githubOrg: org,
      installationId: null,
      repo: project.repo,
      name: 'again',
    });

    expect(again.status).toBe(201);
  });
});

/** Every request but the deletion, which needs the repository typed out. */
const requests = [
  ['GET', '', undefined],
  ['GET', '/tokens', undefined],
  ['PATCH', '', { name: 'Mine' }],
  ['POST', '/tokens', { name: 'Mine' }],
  ['DELETE', '/tokens/some-token', undefined],
] as const;

describe('who may see and change a project', () => {
  it('answers 403 to everything from someone outside the org, 401 without a session', async () => {
    const { project, token, send } = await world();
    const outsider = await signIn('hubot');

    for (const [method, path, body] of requests) {
      expect((await send(method, path, body, outsider.cookie)).status).toBe(403);
      expect((await send(method, path, body, 'targus_session=forged')).status).toBe(401);
    }
    const typed = { repo: project.repo };
    expect((await send('DELETE', '', typed, outsider.cookie)).status).toBe(403);
    expect(await tokenStatus(token)).toBe(200);
  });

  it('lets a member who cannot push to the repository read but not change', async () => {
    const { project, send } = await world('read');

    const answers: number[] = [];
    for (const [method, path, body] of requests) {
      answers.push((await send(method, path, body)).status);
    }
    expect(answers).toEqual([200, 200, 403, 403, 403]);
    const reason = `changing this project needs write access to ${project.repo}`;
    const refused = await send('DELETE', '', { repo: project.repo });
    expect(await refused.json()).toMatchObject({ error: { message: reason } });
    // The page learns it before anybody tries.
    const { readOnlyReason } = GetProjectResponse.parse(await (await send('GET')).json());
    expect(readOnlyReason).toBe(reason);
  });

  it('does not take a silent GitHub for a no, but changes nothing until it answers', async () => {
    const { project, send } = await world('unreachable');

    const read = await send('GET');
    expect(read.status).toBe(200);
    expect(GetProjectResponse.parse(await read.json()).readOnlyReason).toBeNull();

    const refused = await send('PATCH', '', { name: 'Mine' });
    expect(refused.status).toBe(403);
    expect(await refused.text()).toContain('GitHub did not answer; try again in a minute');
    const after = GetProjectResponse.parse(await (await send('GET')).json());
    expect(after.project.name).toBe(project.name);
  });
});

describe('what may not change a project', () => {
  it('does not take a project token, which every CI job has', async () => {
    const { project, token } = await world();

    for (const [method, path] of requests) {
      const headers = { ...bearer(token), 'content-type': 'application/json' };
      const response = await call(`/api/projects/${project.id}${path}`, { method, headers });
      expect(response.status).toBe(401);
    }
  });

  it('refuses a change that a page on another origin sent', async () => {
    const { project, app } = await world();
    const { cookie } = await signIn('octocat');

    const response = await call(
      `/api/projects/${project.id}`,
      {
        method: 'DELETE',
        headers: { cookie, origin: 'https://evil.test', 'content-type': 'application/json' },
        body: JSON.stringify({ repo: project.repo }),
      },
      app,
    );

    expect(response.status).toBe(403);
  });
});
