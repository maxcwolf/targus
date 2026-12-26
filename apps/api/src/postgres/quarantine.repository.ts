import { and, eq } from 'drizzle-orm';

import type { QuarantineRepository } from '../ports/quarantine-repository.ts';
import type { PostgresDatabase } from './database.ts';
import { quarantinedStories } from './schema.ts';

/** Postgres adapter for `quarantined_stories`. */
export function createPostgresQuarantineRepository(db: PostgresDatabase): QuarantineRepository {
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
