import type { Platform, Snapshot } from '@targus/core';

/** A story whose changes and errors do not hold the check back for now (ADR 0050). */
export type QuarantinedStory = Pick<Snapshot, 'storyId' | 'variant'>;

/** The `quarantined_stories` table. */
export interface QuarantineRepository {
  /** The stories of the project's `platform` that are quarantined, in every target of it. */
  listForPlatform(projectId: string, platform: Platform): Promise<QuarantinedStory[]>;
}
