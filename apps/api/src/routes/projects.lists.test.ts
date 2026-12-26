import {
  CreateBuildResponse,
  GetLibraryResponse,
  ListBranchesResponse,
  ListBuildsResponse,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { call, postJson } from '../../test/support/api.ts';
import { createBuildRequest, sha, storyResult } from '../../test/support/fixtures.ts';
import { getAsReviewer, projectWithBuild } from '../../test/support/review.ts';
import { signIn } from '../../test/support/session.ts';

/** A project with a build of pull request 3 from `feature`, then an unfinished one of `main`. */
async function twoBranches() {
  const { token, project, buildId } = await projectWithBuild([storyResult('button')]);
  const request = createBuildRequest(sha('b'), { platform: 'web' });
  const opened = await postJson('/api/builds', token, request);
  const { build } = CreateBuildResponse.parse(await opened.json());
  const { cookie } = await signIn('octocat');
  const read = (path: string) => getAsReviewer(`/api/projects/${project.id}${path}`, cookie);
  return { project, featureBuild: buildId, mainBuild: build.id, read };
}

describe('GET /api/projects/:id/builds filters', () => {
  it('lists the builds of a branch, platform, status or pull request', async () => {
    const { featureBuild, mainBuild, read } = await twoBranches();
    const listed = async (query: string) => {
      const { builds } = ListBuildsResponse.parse(await (await read(`/builds?${query}`)).json());
      return builds.map(({ build }) => build.id);
    };

    expect(await listed('')).toEqual([mainBuild, featureBuild]);
    expect(await listed('branch=feature')).toEqual([featureBuild]);
    expect(await listed('platform=web')).toEqual([mainBuild]);
    expect(await listed('status=pending')).toEqual([featureBuild]);
    expect(await listed('pr=3')).toEqual([featureBuild]);
    expect(await listed('pr=3&platform=web')).toEqual([]);
  });

  it('answers 400 for a filter that no build can match', async () => {
    const { read } = await twoBranches();

    for (const query of ['branch=', 'platform=tv', 'status=open', 'pr=x']) {
      const response = await read(`/builds?${query}`);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'bad_request' } });
    }
  });
});

describe('GET /api/projects/:id/branches', () => {
  it('lists the branches, the one built last first', async () => {
    const { read } = await twoBranches();

    const response = await read('/branches');

    expect(ListBranchesResponse.parse(await response.json()).branches).toEqual(['main', 'feature']);
  });

  it('answers 401, 403 and 404 as the builds list does', async () => {
    const { project, read } = await twoBranches();
    const outsider = await signIn('outsider');
    const path = `/api/projects/${project.id}/branches`;

    expect((await call(path)).status).toBe(401);
    expect((await getAsReviewer(path, outsider.cookie)).status).toBe(403);
    expect((await read('x/branches')).status).toBe(404);
  });
});

describe('GET /api/projects/:id/library of a branch or a build', () => {
  it('shows what was captured there', async () => {
    const { featureBuild, read } = await twoBranches();

    for (const query of ['branch=feature', `build=${featureBuild}`]) {
      const response = await read(`/library?${query}`);
      expect(GetLibraryResponse.parse(await response.json())).toMatchObject({
        basis: 'captured',
        build: { id: featureBuild },
        branches: ['main', 'feature'],
        stories: [{ storyId: 'button', state: 'new', review: 'pending' }],
      });
    }
    expect((await read('/library?branch=')).status).toBe(400);
  });

  it('answers 404 for a build of another project', async () => {
    const { featureBuild } = await twoBranches();
    const { read } = await twoBranches();

    expect((await read(`/library?build=${featureBuild}`)).status).toBe(404);
  });
});
