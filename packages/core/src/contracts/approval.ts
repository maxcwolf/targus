import { z } from 'zod';

import { ImageHash } from './snapshot.ts';

/**
 * The `toHash` of an approved removal: no image has this hash. A build that lost most of its
 * stories waits for a reviewer (`isMassRemoval`), and approving that is remembered like any other
 * change, from the story's image to nothing.
 */
export const removedImageHash: ImageHash = '0'.repeat(64);

/**
 * A reviewer's approval of one story's change, as stored in the `approvals` table (plan.md
 * section 6, rule 3). Any later snapshot of the same project, story and variant that moves from
 * `fromHash` to `toHash` is auto-approved. `fromHash` is `null` when a `new` story was approved.
 */
export const Approval = z.object({
  projectId: z.string().min(1),
  storyId: z.string().min(1),
  variant: z.string().min(1),
  fromHash: ImageHash.nullable(),
  toHash: ImageHash,
  approvedBy: z.string().min(1),
  approvedAt: z.iso.datetime(),
});
export type Approval = z.infer<typeof Approval>;
