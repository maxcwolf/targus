import { describe, expect, it } from 'vitest';

import type { QuarantineRepository } from '../../../src/ports/quarantine-repository.ts';
import type { QuarantineRow } from '../in-memory-quarantine.ts';

/** A quarantine repository, how to make a project, and how to store a row, which none does yet. */
interface QuarantineHarness {
  readonly repository: QuarantineRepository;
  readonly seedProject: (key: string) => Promise<string>;
  readonly add: (row: QuarantineRow) => Promise<unknown>;
}

export function describeQuarantineContract(name: string, harness: () => QuarantineHarness): void {
  describe(`${name} listForPlatform`, () => {
    it("lists a project's quarantined stories of one platform", async () => {
      const { repository, seedProject, add } = harness();
      const projectId = await seedProject('qc-a');
      const otherId = await seedProject('qc-b');
      const story = { projectId, platform: 'ios', storyId: 'clock', variant: 'default' } as const;
      await add(story);
      await add({ ...story, variant: 'dark' });
      await add({ ...story, storyId: 'web-only', platform: 'web' });
      await add({ ...story, storyId: 'other', projectId: otherId });

      const listed = await repository.listForPlatform(projectId, 'ios');

      expect(listed.map(({ storyId, variant }) => `${storyId} ${variant}`).sort()).toEqual([
        'clock dark',
        'clock default',
      ]);
      expect(await repository.listForPlatform(projectId, 'android')).toEqual([]);
    });
  });
}
