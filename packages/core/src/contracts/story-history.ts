import { z } from 'zod';

import { Build, BuildTarget, Platform } from './build.ts';
import { Snapshot } from './snapshot.ts';

/** How many entries a story history request returns when it names no `limit`. */
export const defaultStoryHistoryLimit = 20;
/** The largest `limit` a story history request may ask for. */
export const maxStoryHistoryLimit = 50;

/**
 * `GET /api/projects/:id/history` query: one story of one platform, by its id and variant
 * (`default` when absent). Baselines are per platform and target (ADR 0056), so a history is too;
 * without `target` it is of all of them. `cursor` is opaque; send back a page's `nextCursor`.
 */
export const GetStoryHistoryQuery = z.object({
  storyId: z.string().min(1),
  variant: z.string().min(1).default('default'),
  platform: Platform,
  target: BuildTarget.optional(),
  limit: z.coerce.number().int().min(1).max(maxStoryHistoryLimit).default(defaultStoryHistoryLimit),
  cursor: z.string().min(1).max(128).optional(),
});
export type GetStoryHistoryQuery = z.infer<typeof GetStoryHistoryQuery>;

/**
 * One event in a story's history: its snapshot in a build, and that build. A pull request or branch
 * that shows the same change build after build has one entry for it, the newest, and
 * `repeatedIn` names the story's snapshots in the builds before that say the same, newest first.
 */
export const StoryHistoryEntry = z.object({
  build: Build,
  snapshot: Snapshot,
  repeatedIn: z.array(z.string().min(1)).default([]),
});
export type StoryHistoryEntry = z.infer<typeof StoryHistoryEntry>;

/**
 * `GET /api/projects/:id/history` response: the builds in which the story was anything but
 * `unchanged` (first captured, changed, removed, unstable or errored), on any branch, newest
 * build first. `nextCursor` reads older ones; null when there are none.
 */
export const GetStoryHistoryResponse = z.object({
  entries: z.array(StoryHistoryEntry),
  nextCursor: z.string().min(1).nullable().default(null),
});
export type GetStoryHistoryResponse = z.infer<typeof GetStoryHistoryResponse>;
