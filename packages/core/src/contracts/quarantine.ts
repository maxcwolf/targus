import { z } from 'zod';

import { BuildWithSummary } from './build-summary.ts';
import { BuildTarget, Platform } from './build.ts';
import { Quarantine, SnapshotState } from './snapshot.ts';
import { storable } from './text.ts';

/** The longest reason, in UTF-16 code units. */
export const maxQuarantineReasonLength = 500;

/**
 * `PUT /api/snapshots/:id/quarantine` request body. The reason is plain text, and required: whoever
 * meets the story later has to know what it waits for. Postgres stores no NUL, nor half a surrogate pair.
 */
export const QuarantineRequest = z.object({
  reason: z
    .string()
    .trim()
    .min(1)
    .max(maxQuarantineReasonLength)
    .regex(storable.pattern, storable.message),
  /** Quarantine the story's other variants in the build too: what is flaky in light is so in dark. */
  allVariants: z.boolean().default(false),
});
export type QuarantineRequest = z.infer<typeof QuarantineRequest>;

/**
 * The answer to `PUT` and `DELETE /api/snapshots/:id/quarantine`: the build of the snapshot as it is
 * now counted, and the story's quarantine as it now is. When two reviewers quarantine a story, it keeps
 * the first one's reason.
 */
export const QuarantineResponse = z.object({
  ...BuildWithSummary.shape,
  quarantine: Quarantine.nullable(),
  /** The variants that have this quarantine, or that were released from it. */
  variants: z.array(z.string().min(1)),
});
export type QuarantineResponse = z.infer<typeof QuarantineResponse>;

/** One quarantine: a story, in the variants that were quarantined together, in every target. */
export const QuarantinedStory = z.object({
  platform: Platform,
  storyId: z.string().min(1),
  variants: z.array(z.string().min(1)).min(1),
  title: z.string().min(1).nullable(),
  name: z.string().min(1).nullable(),
  quarantine: Quarantine,
  /** Its newest snapshot that is not `unchanged` or `skipped`: when it last gave trouble. */
  latest: z.object({
    snapshotId: z.string().min(1),
    state: SnapshotState,
    build: z.object({
      id: z.string().min(1),
      number: z.number().int().positive(),
      /** Absent from the answers of a server that names the build alone. */
      target: BuildTarget.default(''),
      createdAt: z.iso.datetime(),
    }),
  }),
});
export type QuarantinedStory = z.infer<typeof QuarantinedStory>;

/** `GET /api/projects/:id/quarantine` response, the story quarantined last first. */
export const ListQuarantineResponse = z.object({ stories: z.array(QuarantinedStory) });
export type ListQuarantineResponse = z.infer<typeof ListQuarantineResponse>;

const captures = z.number().int().nonnegative();

/**
 * `GET /api/snapshots/:id/flakiness` response: how steady the story was in the project's recent
 * builds of its platform (`storyFlakiness`).
 */
export const StoryFlakiness = z.object({
  /** How many of those builds captured the story. */
  captures,
  /** In how many it did not look like its baseline, or failed to render. */
  differed: captures,
  /** How many of the newest ones, in a row, did not differ. */
  steady: captures,
  /** In how many it did not hold still while it was captured. */
  unstable: captures,
  /** How often it went back to an earlier look on one branch or pull request. */
  returned: captures,
  /** On how many branches and pull requests it differed from one baseline, on each in its own way. */
  scattered: captures,
});
export type StoryFlakiness = z.infer<typeof StoryFlakiness>;
