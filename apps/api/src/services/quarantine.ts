import type { Build, Snapshot } from '@targus/core';

import type { ServiceDeps } from './deps.ts';

/** Whether a story of `build` is quarantined now, for `tallySnapshots`. */
export async function quarantineOf(
  deps: Pick<ServiceDeps, 'quarantine'>,
  build: Pick<Build, 'projectId' | 'platform'>,
): Promise<(story: Pick<Snapshot, 'storyId' | 'variant'>) => boolean> {
  const stories = await deps.quarantine.listForPlatform(build.projectId, build.platform);
  const keys = new Set(stories.map(storyKey));
  return (story) => keys.has(storyKey(story));
}

/** One key for a story and its variant. */
export function storyKey({ storyId, variant }: Pick<Snapshot, 'storyId' | 'variant'>): string {
  return `${storyId}\u0000${variant}`;
}
