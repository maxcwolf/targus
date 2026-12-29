import { GetBuildResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newProject, prBuildRequest, sha } from '../../test/support/fixtures.ts';
import { asProject, completion, createTestDeps } from '../../test/support/in-memory.ts';
import { findBaseline } from './baseline.service.ts';
import { createBuild, getBuild } from './build.service.ts';

async function setup() {
  const deps = createTestDeps();
  const project = await deps.projects.create(newProject('devices'));
  const open = async (overrides: Parameters<typeof prBuildRequest>[1] = {}) =>
    (await createBuild(deps, project, prBuildRequest(sha('1'), overrides))).build;
  return { deps, project, open };
}

describe('getBuild and the other builds of the commit', () => {
  it('lists the newest one of each, as it is now', async () => {
    const { deps, project, open } = await setup();
    const phone = await open();
    await open({ target: 'ipad', device: 'iPad mini (A17 Pro)' });
    const again = await open({ target: 'ipad', device: 'iPad mini (A17 Pro)' });
    const web = await open({ platform: 'web', device: 'chromium 141' });
    const at = deps.clock.now();
    await deps.builds.completeWithResults(web.id, [], completion('passed', at));

    const read = await getBuild(deps, asProject(project), phone.id);

    expect(GetBuildResponse.parse(read)).toEqual(read);
    const waiting = { status: 'in_progress', pendingCount: 0 };
    expect(read.siblings).toEqual([
      { ...again, platform: 'ios', target: 'ipad', device: 'iPad mini (A17 Pro)', ...waiting },
      {
        ...web,
        platform: 'web',
        target: '',
        device: 'chromium 141',
        status: 'passed',
        pendingCount: 0,
      },
    ]);
    // Longer than any run takes: the server has given up on it by now.
    deps.clock.advance(24 * 60 * 60 * 1000);
    const later = await getBuild(deps, asProject(project), phone.id);
    expect(later.siblings?.map(({ status }) => status)).toEqual(['failed', 'passed']);
  });
});

describe('findBaseline', () => {
  it('names the build createBuild would compare with, and its system', async () => {
    const { deps, project, open } = await setup();
    const request = prBuildRequest(sha('2'));
    expect(await findBaseline(deps, project, request)).toEqual({ baseline: null });

    const { id, number } = await open({ runtime: 'iOS 26.0', device: 'iPhone 16' });
    await deps.builds.completeWithResults(id, [], completion('passed', deps.clock.now()));

    expect(await findBaseline(deps, project, request)).toMatchObject({
      baseline: { id, number, sha: sha('1'), device: 'iPhone 16', runtime: 'iOS 26.0' },
    });
    expect(await findBaseline(deps, project, { ...request, target: 'ipad' })).toEqual({
      baseline: null,
    });
    const created = await createBuild(deps, project, request);
    expect(created.baselineBuildId).toBe(id);
  });
});
