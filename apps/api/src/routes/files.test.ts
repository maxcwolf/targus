import { maxProjectFileBytes, UploadFileResponse } from '@targus/core';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { bearer, call } from '../../test/support/api.ts';
import { imageHash } from '../../test/support/fixtures.ts';
import { signIn, withCookie } from '../../test/support/session.ts';
import { encode, installedProject, putFile, storybookApp } from '../../test/support/storybook.ts';

describe('PUT /api/files/:hash', () => {
  it('stores a file once, under the project that sent it', async () => {
    const { project, token } = await installedProject();

    const first = UploadFileResponse.parse(await (await putFile(token, 'one')).json());
    const second = UploadFileResponse.parse(await (await putFile(token, 'one')).json());

    expect([first.stored, second.stored]).toEqual([true, false]);
    const object = await env.IMAGES.get(`files/${project.id}/${first.hash}`);
    expect(await object?.bytes()).toEqual(encode('one'));
  });

  it('does not tell a project that another one has the file', async () => {
    const [owner, stranger] = [await installedProject(), await installedProject()];
    await putFile(owner.token, 'shared');

    const response = await putFile(stranger.token, 'shared');

    expect(await response.json()).toMatchObject({ stored: true });
  });

  it('refuses bytes that are not those of the hash, keeping nothing', async () => {
    const { project, token } = await installedProject();

    expect((await putFile(token, 'two', imageHash('a'))).status).toBe(400);
    expect((await putFile(token, 'two', 'not-a-hash')).status).toBe(400);
    expect((await env.IMAGES.list({ prefix: `files/${project.id}/` })).objects).toEqual([]);
  });

  it('refuses a file over the limit', async () => {
    const { token } = await installedProject();

    const response = await putFile(token, 'x'.repeat(maxProjectFileBytes + 1), imageHash('b'));

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { message: 'file larger than 25 MB' } });
  });

  it('needs a project token, and has nothing to read', async () => {
    const { token } = await installedProject();
    const { cookie } = await signIn('octocat');
    const path = `/api/files/${imageHash('c')}`;

    const asReviewer = { method: 'PUT', headers: withCookie(cookie), body: 'x' };
    expect((await call(path, asReviewer, storybookApp)).status).toBe(401);
    expect((await call(path, { headers: bearer(token) }, storybookApp)).status).toBe(404);
  });
});
