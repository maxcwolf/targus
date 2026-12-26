import type { SkippedStory, StoryIndexEntry } from '@targus/core';

/** What `--filter` and `--limit` ask for. */
export interface StorySelection {
  /** Keep only stories whose id or title contains this text. */
  readonly filter?: string;
  /** Capture at most this many stories (after `filter`). */
  readonly limit?: number;
}

/** Keep the stories matching `filter`, then the first `limit` of them. */
export function selectStories(
  stories: readonly StoryIndexEntry[],
  { filter, limit }: StorySelection,
): readonly StoryIndexEntry[] {
  const matching =
    filter === undefined
      ? stories
      : stories.filter((story) => story.id.includes(filter) || story.title.includes(filter));
  return limit === undefined ? matching : matching.slice(0, limit);
}

/** The stories of `index` that `filter` and `limit` left out of `selected`. */
export function notSelected(
  index: readonly StoryIndexEntry[],
  selected: readonly StoryIndexEntry[],
): SkippedStory[] {
  const ids = new Set(selected.map((story) => story.id));
  return index
    .filter((story) => !ids.has(story.id))
    .map((story) => ({ storyId: story.id, reason: 'filter' }));
}
