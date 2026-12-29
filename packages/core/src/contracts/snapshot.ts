import { z } from 'zod';

import { maxInteger } from './text.ts';

/** SHA-256 of the PNG bytes, lowercase hex. Images are content-addressed by this. */
export const ImageHash = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'expected a lowercase sha256 hex digest');
export type ImageHash = z.infer<typeof ImageHash>;

/**
 * The largest PNG the server stores. A screenshot of an interface is far below it. One of a story
 * that is several screens tall and all photographs may not be (ADR 0071).
 */
export const maxImageBytes = 25 * 1024 * 1024;

/**
 * Result of comparing a story's capture with its baseline (plan.md section 6, rule 2).
 * `error` means the story's render errored, so there is no image (ADR 0004, rule 6). `skipped`
 * means the build left the story out on purpose: it has no image, needs no review and keeps its
 * baseline, where a `removed` story is gone (ADR 0050).
 */
export const SnapshotState = z.enum([
  'unchanged',
  'changed',
  'new',
  'removed',
  'unstable',
  'error',
  'skipped',
]);
export type SnapshotState = z.infer<typeof SnapshotState>;

/**
 * Human review of a snapshot. Only `changed` and `new` snapshots wait on a reviewer. `error`
 * snapshots stay `pending` but are never approvable; they clear only when a later build
 * captures the story.
 */
export const ReviewState = z.enum(['pending', 'approved', 'denied']);
export type ReviewState = z.infer<typeof ReviewState>;

/**
 * Why a story was `skipped`: its own `skip` parameter, the run's filter or limit, or because the
 * change cannot have affected it.
 */
export const SkipReason = z.enum(['parameter', 'filter', 'unaffected']);
export type SkipReason = z.infer<typeof SkipReason>;

/** The most rectangles one snapshot may ignore. */
export const maxIgnoredRegions = 100;

const pixels = z.number().int().nonnegative().max(maxInteger);

/**
 * A per-pixel colour tolerance, from 0 (any difference counts) to 1: how far apart two colours may
 * be and still be the same. A story sets its own as `diffThreshold` (ADR 0055).
 */
export const DiffThreshold = z.number().min(0).max(1);

/** A rectangle the diff left out, in pixels of the capture from its top left corner. */
export const IgnoredRegion = z.object({ x: pixels, y: pixels, width: pixels, height: pixels });
export type IgnoredRegion = z.infer<typeof IgnoredRegion>;

/**
 * What a diff counted, and how the story is diffed: the differing pixels, the colour tolerance (0
 * to 1), whether anti-aliased pixels count, and the rectangles left out. Null, or empty, when there
 * was no diff or the CLI did not say. A snapshot and a story result carry the same fields.
 */
export const diffMeasurement = {
  diffPixels: pixels.nullable().default(null),
  diffThreshold: DiffThreshold.nullable().default(null),
  diffIncludeAntiAliasing: z.boolean().nullable().default(null),
  ignoredRegions: z.array(IgnoredRegion).max(maxIgnoredRegions).default([]),
};

/** More hidden points than this say no more: an endless list has as many as it likes. */
const maxHidden = 1_000_000;

/**
 * What a capture could not show of its story, and how much of it, in points (CSS pixels on the web):
 * `inner` is in a part with a fixed height that scrolls or overflows, `modal` is cut off by a native
 * Modal, which is one screen tall, `limit` is past the tallest image targus takes, and `screen` is
 * below the screen of an app that could not lay the story out any taller (ADR 0071).
 */
export const Clipped = z.object({
  reason: z.enum(['inner', 'modal', 'limit', 'screen']),
  hidden: z.number().int().min(1).max(maxHidden),
});
export type Clipped = z.infer<typeof Clipped>;

/** `Clipped` from a measured height, which may be a fraction or beyond every bound. */
export function clippedBy(reason: Clipped['reason'], hidden: number): Clipped {
  return { reason, hidden: Math.min(maxHidden, Math.max(1, Math.round(hidden))) };
}

/**
 * Who quarantined a story, when and why. A quarantined story is captured, compared and shown as any
 * other, but its changes and errors do not hold the check back (ADR 0061).
 */
export const Quarantine = z.object({
  reason: z.string().min(1),
  by: z.object({ login: z.string().min(1), avatarUrl: z.url() }),
  at: z.iso.datetime(),
});
export type Quarantine = z.infer<typeof Quarantine>;

/**
 * One story in one build, as stored in the `snapshots` table. The fields with a default are absent
 * from the answers of a server that predates them.
 */
export const Snapshot = z.object({
  id: z.string().min(1),
  buildId: z.string().min(1),
  storyId: z.string().min(1),
  variant: z.string().min(1),
  /** Storybook's component title and story name; a `removed` or `skipped` story has its baseline's. */
  title: z.string().min(1).nullable(),
  name: z.string().min(1).nullable(),
  imageHash: ImageHash.nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  baselineHash: ImageHash.nullable(),
  diffHash: ImageHash.nullable(),
  diffRatio: z.number().min(0).max(1).nullable(),
  ...diffMeasurement,
  state: SnapshotState,
  review: ReviewState,
  reviewedBy: z.string().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  /** Every pixel is the same colour, usually a capture taken before the story rendered. */
  blank: z.boolean().default(false),
  /** What the capture could not show of the story; null when it shows all of it. */
  clipped: Clipped.nullable().default(null),
  /**
   * The render error of an `error` snapshot, or of the variant whose failure left this `skipped` one
   * without a capture; else null.
   */
  error: z.string().nullable().default(null),
  /**
   * Why the run did not capture the story: of a `skipped` snapshot, or of one that still waits for a
   * review, or for its error to be fixed, from an earlier build (ADR 0056). Null for any other.
   */
  skipReason: SkipReason.nullable().default(null),
  /**
   * A `removed` story whose removal is up to a reviewer, as the build lost most of its stories. It
   * stays so once it is decided.
   */
  confirmRemoval: z.boolean().default(false),
  /**
   * The approved image this capture was found to look like when its results came, so that it passed
   * with that approval (ADR 0056). It stays when the approval is withdrawn. Null for a capture that
   * needed no other image, and from before this was kept.
   */
  matchedApprovalHash: ImageHash.nullable().default(null),
  /**
   * Set while the story is quarantined, and only by `GET /api/builds/:id/snapshots`: it belongs to
   * the story and not to the build, so it is not stored with the snapshot.
   */
  quarantine: Quarantine.optional(),
});
export type Snapshot = z.infer<typeof Snapshot>;
