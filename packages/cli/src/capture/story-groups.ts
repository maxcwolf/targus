import type { StoryIndexEntry } from '@targus/core';

/**
 * The stories in groups that one simulator captures from start to end: neighbours in the index with
 * the same title, so that a component's stories keep their order wherever they are captured.
 */
export function storyGroups(stories: readonly StoryIndexEntry[]): StoryIndexEntry[][] {
  const groups: StoryIndexEntry[][] = [];
  for (const story of stories) {
    const last = groups.at(-1);
    if (last?.[0]?.title === story.title) last.push(story);
    else groups.push([story]);
  }
  return groups;
}
