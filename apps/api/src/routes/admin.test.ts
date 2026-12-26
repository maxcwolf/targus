import {
  CreateProjectResponse,
  CreateProjectTokenResponse,
  CurrentProjectResponse,
} from '@targus/core';
import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import {
  adminToken,
  appWith,
  bearer,
  call,
  createTestProject,
  postJson,
} from '../../test/support/api.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signIn, withCookie } from '../../test/support/session.ts';

const body = {
  githubOrg: 'admin-org',
  installationId: 5,
  repo: 'admin-org/admin-app',
  name: 'admin app',
};

describe('POST /api/admin/projects', () => {
  it('creates a project and returns its token once, matching the contract', async () => {
    const response = await postJson('/api/admin/projects', adminToken, body);

    expect(response.status).toBe(201);
    const parsed = CreateProjectResponse.parse(await response.json());
    expect(parsed.project).toMatchObject({ repo: 'admin-org/admin-app', defaultBranch: 'main' });

    const again = await postJson('/api/admin/projects', adminToken, body);
    expect(again.status).toBe(409);
  });

  it('requires the admin token', async () => {
    expect((await call('/api/admin/projects', { method: 'POST' })).status).toBe(401);
    expect((await postJson('/api/admin/projects', 'wrong', body)).status).toBe(401);
  });

  it('is disabled when ADMIN_TOKEN is not set', async () => {
    const response = await exports.default.fetch('http://targus.test/api/admin/projects', {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: {
        code: 'unauthorized',
        message: 'admin API is disabled',
        requestId: response.headers.get('x-request-id'),
      },
    });
  });
});

describe('POST /api/admin/projects refusals', () => {
  it('answers one 201 and otherwise 409 when the same project is created several times at once', async () => {
    const racing = { ...body, githubOrg: 'admin-race', repo: 'admin-race/app' };

    const responses = await Promise.all(
      [1, 2, 3].map(() => postJson('/api/admin/projects', adminToken, racing)),
    );

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
  });

  it('rejects invalid bodies with 400', async () => {
    const invalid = await postJson('/api/admin/projects', adminToken, { ...body, repo: 'nope' });
    const notJson = await call('/api/admin/projects', {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: '{',
    });

    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'bad_request' } });
    expect(notJson.status).toBe(400);
    expect(await notJson.json()).toEqual({
      error: {
        code: 'bad_request',
        message: 'request body is not valid JSON',
        requestId: notJson.headers.get('x-request-id'),
      },
    });
  });
});

describe('POST /api/admin/projects/installation and /token', () => {
  const github = createRecordingGitHub(['octocat'], { logins: { 5150: 'admin-late' } });
  const app = appWith({ github });
  const post = (path: string, token: string, value: unknown) =>
    call(
      path,
      {
        method: 'POST',
        headers: { ...bearer(token), 'content-type': 'application/json' },
        body: JSON.stringify(value),
      },
      app,
    );

  it('makes a project created before the App was installed one that members can open', async () => {
    const { project } = await createTestProject(null, 'admin-late');
    const { cookie } = await signIn('octocat');
    const open = () => call(`/api/projects/${project.id}`, { headers: withCookie(cookie) }, app);
    expect((await open()).status).toBe(403);

    const request = { repo: project.repo, githubOrg: 'admin-late', installationId: 5150 };
    const response = await post('/api/admin/projects/installation', adminToken, request);

    expect(response.status).toBe(200);
    expect(CurrentProjectResponse.parse(await response.json()).project.id).toBe(project.id);
    expect((await open()).status).toBe(200);
  });

  it('replaces the tokens of a project', async () => {
    const { project, token: old } = await createTestProject(null, 'admin-reset');

    const response = await post('/api/admin/projects/token', adminToken, { repo: project.repo });

    expect(response.status).toBe(201);
    const { token } = CreateProjectTokenResponse.parse(await response.json());
    expect((await call('/api/projects/current', { headers: bearer(token) })).status).toBe(200);
    expect((await call('/api/projects/current', { headers: bearer(old) })).status).toBe(401);
  });

  it('requires the admin token and a valid body', async () => {
    for (const path of ['/api/admin/projects/installation', '/api/admin/projects/token']) {
      expect((await post(path, 'wrong', {})).status).toBe(401);
      expect((await post(path, adminToken, {})).status).toBe(400);
    }
  });
});
