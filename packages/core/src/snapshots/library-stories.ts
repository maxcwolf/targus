import type { LibraryStory } from '../contracts/library.ts';
import type { ImageHash, Snapshot } from '../contracts/snapshot.ts';
import { acceptedImageHash } from './accepted-image-hash.ts';

/** A story of the accepted library, which always has an image. */
export type AcceptedStory = LibraryStory & { readonly imageHash: ImageHash };

function libraryStory<Image extends ImageHash | null>(snapshot: Snapshot, imageHash: Image) {
  const { id: snapshotId, storyId, variant, title, name, state, review, error } = snapshot;
  const isOwn = imageHash !== null && imageHash === snapshot.imageHash;
  const { width, height } = isOwn ? snapshot : { width: null, height: null };
  const story = { storyId, variant, title, name, imageHash, width, height };
  return { ...story, snapshotId, state, review, error };
}

/**
 * The stories a build contributes to the accepted library: each one with an accepted image (plan.md
 * section 6, rule 5). A removed story has none, unless a reviewer has yet to confirm that it is gone,
 * and neither has a new one nobody approved, or one that errored with no baseline.
 */
export function libraryStories(snapshots: readonly Snapshot[]): AcceptedStory[] {
  return snapshots.flatMap((snapshot) => {
    const imageHash = acceptedImageHash(snapshot);
    return imageHash === null ? [] : [libraryStory(snapshot, imageHash)];
  });
}

/**
 * The stories of a build as it captured them, whatever anybody decided: each with its own image, or,
 * when it errored or was skipped, the baseline it kept. One that errored is listed even without any
 * image, for its error; one that was removed is not.
 */
export function capturedStories(snapshots: readonly Snapshot[]): LibraryStory[] {
  return snapshots.flatMap((snapshot) => {
    const { state, imageHash, baselineHash } = snapshot;
    const shown = imageHash ?? baselineHash;
    if (state === 'removed' || (shown === null && state !== 'error')) return [];
    return [libraryStory(snapshot, shown)];
  });
}
