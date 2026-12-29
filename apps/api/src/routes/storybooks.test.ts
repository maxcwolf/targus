import { CompleteStorybookResponse, PublishStorybookResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { bearer, call } from '../../test/support/api.ts';
import { sha } from '../../test/support/fixtures.ts';
import { signIn, withCookie } from '../../test/support/session.ts';
import {
  getStorybookOf,
  installedProject,
  postStorybook,
  publish,
  publishRequest,
  putFile,
  shownStorybook,
  smallStorybook,
  storybookApp,
} from '../../test/support/storybook.ts';
import { maxPublishBytes } from './storybooks.ts';

describe('publishing a Storybook', () => {
  it('asks for the files, takes them, and is done when the last has arrived', async () => {
    const { project, token } = await installedProject();
    const request = await publishRequest();
    const hashes = request.files.map((file) => file.hash);

    const opened = await postStorybook('/api/storybooks', token, request);
    expect(opened.status).toBe(201);
    const { storybook, missingFileHashes } = PublishStorybookResponse.parse(await opened.json());
    expect(storybook.status).toBe('uploading');
    expect(missingFileHashes).toEqual(hashes);

    const [first = '', ...others] = Object.values(smallStorybook);
    for (const text of others) expect((await putFile(token, text)).status).toBe(200);
    const complete = `/api/storybooks/${storybook.id}/complete`;
    const early = await postStorybook(complete, token);
    expect(early.status).toBe(400);
    expect(await early.json()).toMatchObject({
      error: { message: '1 files of the Storybook have not been uploaded' },
    });

    await putFile(token, first);
    for (const response of [
      await postStorybook(complete, token),
      await postStorybook(complete, token),
    ]) {
      expect(response.status).toBe(200);
      expect(CompleteStorybookResponse.parse(await response.json())).toEqual({
        storybook: { id: storybook.id, status: 'ready' },
        url: `http://localhost:8787/projects/${project.id}/library?view=interactive&branch=main&sha=${sha('a')}`,
      });
    }
  });

  it('answers a retry with the same Storybook and only what is still missing', async () => {
    const { token } = await installedProject();
    const request = await publishRequest();
    const first = await postStorybook('/api/storybooks', token, request);
    await putFile(token, smallStorybook['index.json'] ?? '');

    // The CLI lists the directory again, in whatever order it comes.
    const files = [...request.files].reverse();
    const again = await postStorybook('/api/storybooks', token, { ...request, files });

    const { storybook } = PublishStorybookResponse.parse(await first.json());
    const retried = PublishStorybookResponse.parse(await again.json());
    expect(retried.storybook).toEqual(storybook);
    expect(retried.missingFileHashes).toHaveLength(2);
  });
});

describe('publishing across projects', () => {
  it("cannot complete another project's Storybook, or tell that it exists", async () => {
    const owner = await installedProject();
    const stranger = await installedProject();
    const id = await publish(owner.token);

    const known = await postStorybook(`/api/storybooks/${id}/complete`, stranger.token);
    const unknown = await postStorybook('/api/storybooks/none/complete', stranger.token);

    expect([known.status, unknown.status]).toEqual([404, 404]);
  });

  it('cannot publish files only another project has uploaded', async () => {
    const owner = await installedProject();
    const stranger = await installedProject();
    await publish(owner.token);

    const opened = await postStorybook('/api/storybooks', stranger.token, await publishRequest());
    const { storybook, missingFileHashes } = PublishStorybookResponse.parse(await opened.json());
    expect(missingFileHashes).toHaveLength(3);
    const completed = await postStorybook(
      `/api/storybooks/${storybook.id}/complete`,
      stranger.token,
    );

    expect(completed.status).toBe(400);
  });
});

describe('publishing requests that are refused', () => {
  it('refuses a path that leaves the directory, and a body that is too large', async () => {
    const { token } = await installedProject();
    const files = { ...smallStorybook, '../../images/a.png': 'x' };

    const escaping = await postStorybook('/api/storybooks', token, await publishRequest(files));
    const huge = await postStorybook('/api/storybooks', token, 'x'.repeat(maxPublishBytes));

    expect(escaping.status).toBe(400);
    expect(huge.status).toBe(413);
    expect(await huge.json()).toMatchObject({
      error: { message: 'list of files larger than 1.5 MB' },
    });
  });

  it('needs a project token, which a session is not', async () => {
    const { cookie } = await signIn('octocat');
    const init = { method: 'POST', headers: withCookie(cookie), body: '{}' };

    for (const path of ['/api/storybooks', '/api/storybooks/x/complete']) {
      expect((await call(path, init, storybookApp)).status).toBe(401);
    }
  });
});

describe('GET /api/projects/:id/storybook', () => {
  it('finds the Storybook of the commit, else the newest of the branch', async () => {
    const { project, token } = await installedProject();
    const { cookie } = await signIn('octocat');
    const main = await publish(token);
    const pr = await publish(token, smallStorybook, { sha: sha('b'), branch: 'pr' });
    const shown = async (query: string) => (await shownStorybook(project.id, cookie, query)).id;

    expect(await shown(`sha=${sha('b')}&branch=main`)).toBe(pr);
    expect(await shown(`sha=${sha('c')}&branch=main`)).toBe(main);
    expect(await shown('branch=pr')).toBe(pr);
    for (const query of [`sha=${sha('c')}`, 'branch=none']) {
      const none = await getStorybookOf(project.id, cookie, query);
      expect(await none.json()).toEqual({ storybook: null });
    }
    expect((await getStorybookOf(project.id, cookie, '')).status).toBe(400);
  });

  it('still finds the Storybook of a branch after another branch publishes the same commit', async () => {
    const { project, token } = await installedProject();
    const { cookie } = await signIn('octocat');
    const main = await publish(token);
    const feature = await publish(token, smallStorybook, { branch: 'feature' });

    expect((await shownStorybook(project.id, cookie, 'branch=main')).id).toBe(main);
    expect((await shownStorybook(project.id, cookie, 'branch=feature')).id).toBe(feature);
  });

  it("does not take a pull request from a fork's main for the default branch", async () => {
    const { project, token } = await installedProject();
    const { cookie } = await signIn('octocat');
    const main = await publish(token);
    const fork = await publish(token, smallStorybook, { sha: sha('b'), prNumber: 5 });

    expect((await shownStorybook(project.id, cookie, 'branch=main')).id).toBe(main);
    const ofCommit = `sha=${sha('b')}&branch=main`;
    expect((await shownStorybook(project.id, cookie, ofCommit)).id).toBe(fork);
  });
});

describe('GET /api/projects/:id/storybook, as to who sees which', () => {
  it('does not show a Storybook whose files have not all arrived', async () => {
    const { project, token } = await installedProject();
    const { cookie } = await signIn('octocat');
    await postStorybook('/api/storybooks', token, await publishRequest());

    const response = await getStorybookOf(project.id, cookie);

    expect(await response.json()).toEqual({ storybook: null });
  });

  it('gives a link to members of the org only, and lets no cache keep it', async () => {
    const { project, token } = await installedProject();
    await publish(token);
    const path = `/api/projects/${project.id}/storybook?branch=main`;
    const [member, outsider] = [await signIn('octocat'), await signIn('outsider')];

    const shown = await getStorybookOf(project.id, member.cookie);
    expect(shown.status).toBe(200);
    expect(shown.headers.get('cache-control')).toBe('no-store');
    const refused = await getStorybookOf(project.id, outsider.cookie);
    expect(refused.status).toBe(403);
    expect(await refused.text()).not.toContain('storybook-files');
    expect((await call(path, {}, storybookApp)).status).toBe(401);
    expect((await call(path, { headers: bearer(token) }, storybookApp)).status).toBe(401);
    expect((await getStorybookOf('no-such-project', member.cookie)).status).toBe(404);
  });
});

describe('the publishedStorybook feature', () => {
  it('has no routes while it is off, which it is by default', async () => {
    const requests: [string, string][] = [
      ['POST', '/api/storybooks'],
      ['POST', '/api/storybooks/x/complete'],
      ['PUT', '/api/files/x'],
      ['GET', '/api/projects/x/storybook?branch=main'],
      ['GET', '/api/storybook-files/x/iframe.html'],
    ];
    for (const [method, path] of requests) {
      const response = await call(path, { method });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        error: { message: 'the publishedStorybook feature is turned off on this server' },
      });
    }
  });
});
