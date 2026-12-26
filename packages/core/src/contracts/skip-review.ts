import { z } from 'zod';

import { CheckRunMissing } from './build-summary.ts';
import { BuildTarget, GitSha, Platform } from './build.ts';

/**
 * `POST /api/builds/skip` request body, authenticated by project token: the commit has nothing to
 * review for this platform and target, so its check may pass without a capture (ADR 0058).
 */
export const SkipReviewRequest = z.object({
  sha: GitSha,
  platform: Platform,
  target: BuildTarget.default(''),
});
export type SkipReviewRequest = z.infer<typeof SkipReviewRequest>;

/**
 * `POST /api/builds/skip` response. `check` is the name of the check. `notPosted` says why no
 * passing status was sent, and is null when it was: `has_build` when the commit has a build with
 * results, whose review the check keeps showing.
 */
export const SkipReviewResponse = z.object({
  check: z.string().min(1),
  notPosted: z.enum([...CheckRunMissing.options, 'has_build']).nullable(),
});
export type SkipReviewResponse = z.infer<typeof SkipReviewResponse>;
