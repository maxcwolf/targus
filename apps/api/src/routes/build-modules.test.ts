import { CreateBuildResponse, FindBaselineResponse, maxModulesBytes } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { bearer, call, createTestProject, postJson } from '../../test/support/api.ts';
import { createBuildRequest, sha, storyResult } from '../../test/support/fixtures.ts';
import { getAsReviewer, projectWithBuild } from '../../test/support/review.ts';
import { signIn } from '../../test/support/session.ts';

const list = new Uint8Array([0x1f, 0x8b, 1, 2, 3]);

async function openBuild() {
  const { token } = await createTestProject(42);
  const created = await postJson('/api/builds', token, createBuildRequest(sha('a')));
  const { build } = CreateBuildResponse.parse(await created.json());
  return { token, path: `/api/builds/${build.id}/modules` };
}

const put = (path: string, token: string, body: Uint8Array<ArrayBuffer>) =>
  call(path, { method: 'PUT', headers: bearer(token), body });

describe('PUT and GET /api/builds/:id/modules', () => {
  it('keeps the bytes of a build as they are, the last ones sent', async () => {
    const { token, path } = await openBuild();
    expect((await call(path, { headers: bearer(token) })).status).toBe(404);

    expect(await (await put(path, token, new Uint8Array([1]))).json()).toMatchObject({
      stored: true,
    });
    expect((await put(path, token, list)).status).toBe(200);
    const read = await call(path, { headers: bearer(token) });

    expect(new Uint8Array(await read.arrayBuffer())).toEqual(list);
    expect(read.headers.get('content-type')).toBe('application/gzip');
    expect(read.headers.get('content-encoding')).toBeNull();
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('refuses a list over 2 MB, another project, and a reviewer', async () => {
    const { token, path } = await openBuild();
    await put(path, token, list);
    const stranger = await createTestProject(42);
    const { cookie } = await signIn('octocat');

    expect((await put(path, token, new Uint8Array(maxModulesBytes + 1))).status).toBe(413);
    expect((await put(path, stranger.token, list)).status).toBe(404);
    expect((await call(path, { headers: bearer(stranger.token) })).status).toBe(404);
    expect((await getAsReviewer(path, cookie)).status).toBe(401);
  });
});

describe('POST /api/builds/baseline', () => {
  it('answers a project token with the build to compare with, and what it has', async () => {
    const { token, buildId } = await projectWithBuild([storyResult('button')], { main: true });
    const asked = { branch: 'feature', prNumber: 3, mergeBaseSha: sha('a'), ancestors: [] };
    const ask = async () =>
      FindBaselineResponse.parse(
        await (await postJson('/api/builds/baseline', token, asked)).json(),
      ).baseline;

    expect(await ask()).toEqual({
      id: buildId,
      number: 1,
      sha: sha('a'),
      device: 'iPhone 17',
      runtime: null,
      hasModules: false,
      partial: false,
      stories: [{ storyId: 'button', variant: 'default', carriesOver: true }],
    });
    await put(`/api/builds/${buildId}/modules`, token, list);
    expect(await ask()).toMatchObject({ hasModules: true });
    expect((await postJson('/api/builds/baseline', 'wrong', asked)).status).toBe(401);
    expect((await postJson('/api/builds/baseline', token, {})).status).toBe(400);
  });
});
