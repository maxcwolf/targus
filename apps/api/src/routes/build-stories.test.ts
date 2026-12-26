import { BuildStories, CreateBuildResponse, maxBuildStoriesBytes } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { bearer, call, createTestProject, postJson } from '../../test/support/api.ts';
import { createBuildRequest, sha } from '../../test/support/fixtures.ts';
import { getAsReviewer } from '../../test/support/review.ts';
import { signIn, withCookie } from '../../test/support/session.ts';

const stories: BuildStories = {
  version: 1,
  components: { Button: { description: 'A button', props: [] } },
  stories: {
    'button--primary': {
      title: 'Button',
      sourcePath: 'src/Button.stories.tsx',
      description: null,
      args: [{ name: 'label', value: '"</script>"' }],
      play: 'none',
    },
  },
  thumbnails: {},
};

async function openBuild() {
  const { token } = await createTestProject(42);
  const created = await postJson('/api/builds', token, createBuildRequest(sha('a')));
  const { build } = CreateBuildResponse.parse(await created.json());
  return { token, path: `/api/builds/${build.id}/stories` };
}

const put = (path: string, headers: Record<string, string>, body: unknown) =>
  call(path, { method: 'PUT', headers, body: JSON.stringify(body) });

describe('PUT and GET /api/builds/:id/stories', () => {
  it('keeps the document of a build, and the last one sent', async () => {
    const { token, path } = await openBuild();
    const member = await signIn('octocat');
    const later = { ...stories, components: {} };

    expect((await call(path, { headers: bearer(token) })).status).toBe(404);
    const first = await put(path, bearer(token), stories);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ stored: true });
    const read = await getAsReviewer(path, member.cookie);
    expect(BuildStories.parse(await read.json())).toEqual(stories);
    expect(read.headers.get('content-type')).toBe('application/json');
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');

    await put(path, bearer(token), later);
    const replaced = await put(path, bearer(token), later);
    expect(await replaced.json()).toMatchObject({ stored: false });
    expect(await (await call(path, { headers: bearer(token) })).json()).toEqual(later);
  });

  it('refuses what is not a document, and one over 1 MB', async () => {
    const { token, path } = await openBuild();

    const wrong = await put(path, bearer(token), { ...stories, version: 2 });
    const huge = await put(path, bearer(token), 'x'.repeat(maxBuildStoriesBytes));

    expect([wrong.status, huge.status]).toEqual([400, 413]);
    expect((await call(path, { headers: bearer(token) })).status).toBe(404);
  });

  it('is written and read by the project of the build and the members of its org', async () => {
    const { token, path } = await openBuild();
    await put(path, bearer(token), stories);
    const stranger = await createTestProject(42);
    const [member, outsider] = [await signIn('octocat'), await signIn('outsider')];

    expect((await put(path, bearer(stranger.token), stories)).status).toBe(404);
    expect((await call(path, { headers: bearer(stranger.token) })).status).toBe(404);
    expect((await getAsReviewer(path, outsider.cookie)).status).toBe(403);
    expect((await put(path, withCookie(member.cookie), stories)).status).toBe(401);
    expect((await call(path)).status).toBe(401);
  });
});
