import { GetBuildResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newProject, prBuildRequest, sha } from '../../test/support/fixtures.ts';
import { asProject, completion, createTestDeps } from '../../test/support/in-memory.ts';
import { createBuild, getBuild } from './build.service.ts';

describe('getBuild of an outdated build', () => {
  it('names the newest build of the same pull request that has results', async () => {
    const deps = createTestDeps();
    const project = await deps.projects.create(newProject('outdated'));
    const open = async (digit: string, branch = 'feature') => {
      const request = prBuildRequest(sha(digit), { branch });
      const { build } = await createBuild(deps, project, request);
      await deps.builds.completeWithResults(build.id, [], completion('passed', deps.clock.now()));
      return build;
    };
    const first = await open('1');
    const second = await open('2');
    await open('3', 'another');
    await createBuild(deps, project, prBuildRequest(sha('4')));

    const read = async (id: string) => getBuild(deps, asProject(project), id);

    const outdated = await read(first.id);
    expect(GetBuildResponse.parse(outdated)).toEqual(outdated);
    expect(outdated.newerBuild).toEqual({ id: second.id, number: second.number });
    expect(await read(second.id)).not.toHaveProperty('newerBuild');
  });
});
