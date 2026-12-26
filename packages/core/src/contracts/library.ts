import { z } from 'zod';

import { Build, BuildTarget, Platform } from './build.ts';
import { ImageHash } from './snapshot.ts';

/** One story of a project's library: its accepted image on the default branch. */
export const LibraryStory = z.object({
  storyId: z.string().min(1),
  variant: z.string().min(1),
  /** Storybook's component title and story name, when the capture reported them. */
  title: z.string().min(1).nullable(),
  name: z.string().min(1).nullable(),
  imageHash: ImageHash,
});
export type LibraryStory = z.infer<typeof LibraryStory>;

/**
 * `GET /api/projects/:id/library` query. `platform` picks which platform's library to read
 * (ADR 0036), and `target` which of its targets' (ADR 0056); without them, the first of the
 * response's `platforms` and `targets`.
 */
export const GetLibraryQuery = z.object({
  platform: Platform.optional(),
  target: BuildTarget.optional(),
});
export type GetLibraryQuery = z.infer<typeof GetLibraryQuery>;

/**
 * `GET /api/projects/:id/library` response: every accepted story of one platform and target on the
 * project's default branch, and the `build` that shows them: the latest there that can be a baseline
 * (`canBeBaseline`). `platforms` lists every platform that has one, in `Platform` order (ios,
 * android, web), and `platform` is the one shown: the query's, else the first of `platforms`, else
 * null. `targets` and `target` say the same of the targets of that platform, '' first. `build` is
 * null, and `stories` empty, while nothing is accepted there.
 */
export const GetLibraryResponse = z.object({
  platform: Platform.nullable(),
  platforms: z.array(Platform),
  /** Absent, as `targets` is, from the answers of a server that predates targets. */
  target: BuildTarget.default(''),
  targets: z.array(BuildTarget).default([]),
  build: Build.nullable(),
  stories: z.array(LibraryStory),
});
export type GetLibraryResponse = z.infer<typeof GetLibraryResponse>;
