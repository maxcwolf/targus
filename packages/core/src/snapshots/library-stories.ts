import type { LibraryStory } from '../contracts/library.ts';
import type { Snapshot } from '../contracts/snapshot.ts';
import { acceptedImageHash } from './accepted-image-hash.ts';

/**
 * The stories a build contributes to the library: each one with an accepted image (plan.md section
 * 6, rule 5). A removed story has none, unless a reviewer has yet to confirm that it is gone, and
 * neither has a new one nobody approved, or one that errored with no baseline.
 */
export function libraryStories(snapshots: readonly Snapshot[]): LibraryStory[] {
  return snapshots.flatMap((snapshot) => {
    const imageHash = acceptedImageHash(snapshot);
    if (imageHash === null) return [];
    const { storyId, variant, title, name } = snapshot;
    return [{ storyId, variant, title, name, imageHash }];
  });
}
