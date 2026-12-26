import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { quarantinedStories } from '../db/schema.ts';
import type { QuarantineRepository } from '../ports/quarantine-repository.ts';

/** D1 adapter for `quarantined_stories`. */
export function createQuarantineRepository(database: D1Database): QuarantineRepository {
  const db = drizzle(database);
  return {
    listForPlatform: (projectId, platform) =>
      db
        .select({ storyId: quarantinedStories.storyId, variant: quarantinedStories.variant })
        .from(quarantinedStories)
        .where(
          and(
            eq(quarantinedStories.projectId, projectId),
            eq(quarantinedStories.platform, platform),
          ),
        ),
  };
}
