import type { ServiceDeps } from './deps.ts';

// What is deleted to keep the storage from growing for ever (ADR 0060). Which builds, images and
// files nothing needs is for the repositories to say, in one statement each, so that nothing can
// come to need them in between.

type RetentionDeps = Pick<
  ServiceDeps,
  'builds' | 'clock' | 'config' | 'files' | 'fileStore' | 'images' | 'imageStore' | 'storybooks'
>;

/** What one run deleted. */
export interface Deleted {
  /** Builds that lost the snapshots of their unchanged stories. */
  readonly builds: number;
  readonly images: number;
  readonly files: number;
}

const dayMs = 24 * 3_600_000;

/**
 * The most one run deletes, so that a first run cannot use up what D1's free plan writes in a day,
 * which would stop every build. What is left waits for the next run.
 */
const perRun = { snapshots: 10_000, images: 2000, files: 5000 } as const;

/** A file is sent before the Storybook or build that names it is complete. */
const newFileMs = dayMs;

/** Delete the files of `projectIds` that nothing names any more. */
async function deleteUnusedFiles(
  deps: RetentionDeps,
  projectIds: ReadonlySet<string>,
): Promise<number> {
  const uploadedBefore = new Date(deps.clock.now().getTime() - newFileMs);
  let deleted = 0;
  for (const projectId of projectIds) {
    if (deleted >= perRun.files) break;
    const limit = perRun.files - deleted;
    const unused = await deps.files.forgetUnused(projectId, uploadedBefore, limit);
    await deps.fileStore.delete(projectId, unused);
    deleted += unused.length;
  }
  return deleted;
}

/**
 * Delete what is older than `RETENTION_DAYS` and not needed: snapshots of unchanged stories, then the
 * images only they showed, old Storybooks, and the files only those consisted of. Rows go before
 * their bytes: a run that dies in between leaves bytes nobody can name, never a name without bytes.
 */
export async function deleteOldData(deps: RetentionDeps): Promise<Deleted> {
  const { retentionDays } = deps.config;
  if (retentionDays === null) return { builds: 0, images: 0, files: 0 };
  const now = deps.clock.now();
  const before = new Date(now.getTime() - retentionDays * dayMs);

  const request = { createdBefore: before, maxSnapshots: perRun.snapshots };
  const projectsOfPruned = await deps.builds.prune(request, now);
  const images = await deps.images.forgetUnused(before, now, perRun.images);
  await deps.imageStore.delete(images);

  const projectsOfStorybooks = await deps.storybooks.deleteOlderThan(before);
  const affected = new Set([...projectsOfPruned, ...projectsOfStorybooks]);
  const files = await deleteUnusedFiles(deps, affected);
  return { builds: projectsOfPruned.length, images: images.length, files };
}
