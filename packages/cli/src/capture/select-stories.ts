import type { SkippedStory, StoryIndexEntry } from '@targus/core';

/** What `--filter` and `--limit` ask for. */
export interface StorySelection {
  /** Keep only stories whose id or title contains this text. */
  readonly filter?: string;
  /** Capture at most this many stories (after `filter`). */
  readonly limit?: number;
  /** Of all stories, those that need no capture (`--only-changed`); asked once. */
  readonly leaveOut?: (index: readonly StoryIndexEntry[]) => readonly SkippedStory[];
}

export interface SelectedStories {
  readonly stories: readonly StoryIndexEntry[];
  readonly skipped: readonly SkippedStory[];
}

/** The stories matching `filter`, then the first `limit` of them. */
function matching(
  stories: readonly StoryIndexEntry[],
  { filter, limit }: StorySelection,
): readonly StoryIndexEntry[] {
  const found =
    filter === undefined
      ? stories
      : stories.filter((story) => story.id.includes(filter) || story.title.includes(filter));
  return limit === undefined ? found : found.slice(0, limit);
}

/** Which stories of `index` to capture, and why each of the others is not. */
export function selectStories(
  index: readonly StoryIndexEntry[],
  selection: StorySelection,
): SelectedStories {
  const kept = matching(index, selection);
  const keptIds = new Set(kept.map(({ id }) => id));
  const leftOut = (selection.leaveOut?.(index) ?? []).filter(({ storyId }) => keptIds.has(storyId));
  const leftOutIds = new Set(leftOut.map(({ storyId }) => storyId));
  return {
    stories: kept.filter(({ id }) => !leftOutIds.has(id)),
    skipped: [
      ...index
        .filter(({ id }) => !keptIds.has(id))
        .map(({ id }): SkippedStory => ({ storyId: id, reason: 'filter' })),
      ...leftOut,
    ],
  };
}
