import { z } from 'zod';

import { Build, BuildTarget, Platform } from './build.ts';
import { ListBranchesResponse } from './build-summary.ts';
import { ImageHash, ReviewState, SnapshotState } from './snapshot.ts';

/**
 * Which images a library shows: the `accepted` ones, or what one build `captured`, whether anybody
 * accepted it or not.
 */
export const LibraryBasis = z.enum(['accepted', 'captured']);
export type LibraryBasis = z.infer<typeof LibraryBasis>;

/**
 * One story of a library, in one variant. The fields with a default are absent from the answers of a
 * server that predates them.
 */
export const LibraryStory = z.object({
  storyId: z.string().min(1),
  variant: z.string().min(1),
  /** Storybook's component title and story name, when the capture reported them. */
  title: z.string().min(1).nullable(),
  name: z.string().min(1).nullable(),
  /**
   * The image shown. A captured story that errored, or was left out on purpose, shows its baseline.
   * Null only for a captured story that errored and has none.
   */
  imageHash: ImageHash.nullable(),
  /** The story's snapshot in the library's `build`, and what that build says of it. */
  snapshotId: z.string().min(1).nullable().default(null),
  state: SnapshotState.nullable().default(null),
  review: ReviewState.nullable().default(null),
  /** The render error of a story that errored in that build, else null. */
  error: z.string().nullable().default(null),
  /** Of the image shown, in pixels; null when it is not the one that build captured. */
  width: z.number().int().positive().nullable().default(null),
  height: z.number().int().positive().nullable().default(null),
});
export type LibraryStory = z.infer<typeof LibraryStory>;

/**
 * `GET /api/projects/:id/library` query. Without `branch` and `build` it is the accepted library of
 * the default branch. `branch` shows what the newest build of that branch captured, and `build` what
 * that build did. `platform` picks which platform's library to read (ADR 0036), and `target` which of
 * its targets' (ADR 0056); without them, the first of the response's `platforms` and `targets`. A
 * build has one of each, so with `build` the other three are ignored. `basis` goes with `build`:
 * `accepted` shows what is accepted as of that build, where it is otherwise what the build captured.
 */
export const GetLibraryQuery = z.object({
  platform: Platform.optional(),
  target: BuildTarget.optional(),
  branch: z.string().min(1).max(255).optional(),
  build: z.string().min(1).max(128).optional(),
  basis: LibraryBasis.optional(),
});
export type GetLibraryQuery = z.infer<typeof GetLibraryQuery>;

/**
 * `GET /api/projects/:id/library` response: the stories of one platform and target, and the `build`
 * that shows them. `basis` says whether they are the accepted images of the project's default branch,
 * where `build` is the latest there that can be a baseline (`canBeBaseline`), or what `build`
 * captured, whatever its outcome.
 *
 * `platforms` lists every platform the branch has such a build of, in `Platform` order (ios, android,
 * web), and `platform` is the one shown: the query's, else the first of `platforms`, else null.
 * `targets` and `target` say the same of the targets of that platform, '' first. `build` is null, and
 * `stories` empty, while there is no such build. `builds` are the newest of the same branch,
 * platform and target that have results, newest first, to pick one from; `build` itself may be older.
 * `branches` is what `ListBranchesResponse` has.
 */
export const GetLibraryResponse = z.object({
  /** Absent, as `builds` and `branches` are, from the answers of a server that knows no other basis. */
  basis: LibraryBasis.default('accepted'),
  platform: Platform.nullable(),
  platforms: z.array(Platform),
  /** Absent, as `targets` is, from the answers of a server that predates targets. */
  target: BuildTarget.default(''),
  targets: z.array(BuildTarget).default([]),
  build: Build.nullable(),
  stories: z.array(LibraryStory),
  builds: z.array(Build).default([]),
  branches: ListBranchesResponse.shape.branches.default([]),
});
export type GetLibraryResponse = z.infer<typeof GetLibraryResponse>;
