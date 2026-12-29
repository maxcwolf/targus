import type { Build, Quarantine, Snapshot } from '@targus/core';

import type { ServiceDeps } from './deps.ts';

type StoryOfBuild = Pick<Snapshot, 'storyId' | 'variant'>;

/** The stories that are quarantined now on the platform of `build`, by `storyKey`. */
export async function quarantineOf(
  deps: Pick<ServiceDeps, 'quarantine'>,
  build: Pick<Build, 'projectId' | 'platform'>,
): Promise<ReadonlyMap<string, Quarantine>> {
  const stories = await deps.quarantine.listForPlatform(build.projectId, build.platform);
  return new Map(stories.map((story) => [storyKey(story), story.quarantine]));
}

/** Whether a story is in `quarantined`, for `tallySnapshots`. */
export function isIn(quarantined: ReadonlyMap<string, unknown>): (story: StoryOfBuild) => boolean {
  return (story) => quarantined.has(storyKey(story));
}

/** One key for a story and its variant. */
export function storyKey({ storyId, variant }: StoryOfBuild): string {
  return `${storyId}\u0000${variant}`;
}
