import { describe, expect, it } from 'vitest';

import {
  captured,
  createBuildRequest,
  imageHash,
  newProject,
  sha,
} from '../../test/support/fixtures.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createBuild } from './build.service.ts';

describe('createBuild approved images', () => {
  it('names the images approved for a story whose capture is neither one of them nor the baseline', async () => {
    const deps = createTestDeps();
    const project = await deps.projects.create(newProject('images'));
    const approve = async (storyId: string, toHash: string) => {
      deps.clock.advance(1000);
      const pair = { storyId, variant: 'default', fromHash: null, toHash };
      const by = { approvedBy: 'octocat', approvedAt: deps.clock.now().toISOString() };
      await deps.approvals.create(`${storyId}-${toHash}`, {
        projectId: project.id,
        ...pair,
        ...by,
      });
      await deps.images.record({ hash: toHash, sizeBytes: 1, width: 1, height: 1 }, new Date(0));
    };
    await approve('again', imageHash('1'));
    await approve('again', imageHash('2'));
    for (const digit of '6789abc') await approve('often', imageHash(digit));
    await approve('exact', imageHash('3'));
    await approve('exact', imageHash('4'));

    const response = await createBuild(
      deps,
      project,
      createBuildRequest(sha('a'), {
        snapshots: [
          captured('again', imageHash('5')),
          captured('often', imageHash('5')),
          captured('exact', imageHash('3')),
          captured('unknown', imageHash('6')),
        ],
      }),
    );

    // The last approved comes last, where a CLI that takes only one image of a story finds it.
    const offered = response.approvedImages.map(({ storyId, imageHash: hash }) => [storyId, hash]);
    expect(offered).toEqual([
      ...['1', '2'].map((digit) => ['again', imageHash(digit)]),
      ...['8', '9', 'a', 'b', 'c'].map((digit) => ['often', imageHash(digit)]),
    ]);
    // It is about to be downloaded, so it counts as used.
    expect(deps.images.records.get(imageHash('2'))?.lastReferencedAt).toEqual(deps.clock.now());
  });
});
