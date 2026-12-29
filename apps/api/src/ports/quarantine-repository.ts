import type { Platform, Quarantine, QuarantinedStory } from '@targus/core';

import type { StoryRef } from './build-repository.ts';

/** Variants of a story to quarantine together, in every target of its platform (ADR 0050). */
export interface NewQuarantine extends Pick<StoryRef, 'platform' | 'storyId'> {
  readonly projectId: string;
  readonly variants: readonly string[];
  readonly reason: string;
  /** The id of the user who asked for it. */
  readonly createdBy: string;
  readonly createdAt: Date;
}

/** One quarantine: the variants of the story that were quarantined together, at that moment. */
export interface QuarantineRef extends Pick<StoryRef, 'platform' | 'storyId'> {
  readonly createdAt: Date;
}

/** A variant of a story that is quarantined, and who asked for it, when and why. */
export interface QuarantineRecord extends StoryRef {
  readonly quarantine: Quarantine;
}

/** The same with what `listForProject` says of it. */
export interface ListedQuarantine
  extends QuarantineRecord, Pick<QuarantinedStory, 'title' | 'name' | 'latest'> {}

/** The `quarantined_stories` table. */
export interface QuarantineRepository {
  /** The stories of the project's `platform` that are quarantined. */
  listForPlatform(projectId: string, platform: Platform): Promise<QuarantineRecord[]>;
  /**
   * The quarantined stories of the project, the one quarantined last first, each with its newest
   * snapshot that is not `unchanged` or `skipped`. Every story has one: the first capture of a story
   * is `new`.
   */
  listForProject(projectId: string): Promise<ListedQuarantine[]>;
  /** Quarantine variants of a story. One that is quarantined already stays as it is. */
  add(quarantine: NewQuarantine): Promise<void>;
  /** Give a quarantine another reason. */
  setReason(projectId: string, quarantine: QuarantineRef, reason: string): Promise<void>;
  /** End a quarantine, if it has not ended. */
  remove(projectId: string, quarantine: QuarantineRef): Promise<void>;
}
