import { z } from 'zod';

import { BuildRuntime, GitSha } from './build.ts';
import { CreateBuildRequest } from './create-build.ts';

/**
 * `POST /api/builds/baseline`: which build `POST /api/builds` would compare such a build with. It
 * stores nothing. Asked before a capture, to leave out what the change cannot have affected, and to
 * capture on the same system (ADR 0069).
 */
export const FindBaselineRequest = CreateBuildRequest.pick({
  platform: true,
  target: true,
  branch: true,
  prNumber: true,
  mergeBaseSha: true,
  ancestors: true,
  olderAncestors: true,
});
export type FindBaselineRequest = z.infer<typeof FindBaselineRequest>;

/**
 * The baseline, and each story it has in each variant, without the removed ones. `carriesOver` says
 * whether a run with the same code may leave the story out. A `partial` baseline may lack stories that
 * the project has.
 */
export const FindBaselineResponse = z.object({
  baseline: z
    .object({
      id: z.string().min(1),
      number: z.number().int().positive(),
      sha: GitSha,
      device: z.string().min(1),
      /** Null when the CLI that captured it did not say. */
      runtime: BuildRuntime.nullable(),
      /** Whether `GET /api/builds/:id/modules` has something to compare with. */
      hasModules: z.boolean(),
      partial: z.boolean(),
      stories: z.array(
        z.object({
          storyId: z.string().min(1),
          variant: z.string().min(1),
          carriesOver: z.boolean(),
        }),
      ),
    })
    .nullable(),
});
export type FindBaselineResponse = z.infer<typeof FindBaselineResponse>;
