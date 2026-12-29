import { z } from 'zod';

import {
  Appearance,
  BuildRuntime,
  BuildTarget,
  BuildTrigger,
  CiUrl,
  CliVersion,
  GitSha,
  NotMeasured,
  PixelRatio,
  Platform,
} from './build.ts';
import { ImageHash } from './snapshot.ts';
import { BuildLabel, identifier, perStory, PositiveInteger, StoryId, VariantName } from './text.ts';

/** How many ancestors go into `ancestors`, which older servers limit, and into `olderAncestors`. */
export const maxNearAncestors = 100;
export const maxOlderAncestors = 1900;

/** One captured story the CLI reports when it opens a build. */
export const CapturedSnapshot = z.object({
  storyId: StoryId,
  variant: VariantName.default('default'),
  imageHash: ImageHash,
  width: PositiveInteger,
  height: PositiveInteger,
});
export type CapturedSnapshot = z.infer<typeof CapturedSnapshot>;

/**
 * A caller-chosen key that makes opening a build safe to retry (ADR 0027): one per `targus run`,
 * sent with every attempt. Printable ASCII, so it is never mistaken for anything else in a log.
 */
const IdempotencyKey = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\x21-\x7e]+$/, 'printable ASCII without spaces');

/**
 * `POST /api/builds` request body (plan.md section 5.2). Authenticated by project token.
 * `ancestors` is the first-parent ancestor list of the merge base, nearest first, so the server
 * can pick the nearest ancestor that has a build (plan.md section 6, rule 1). `olderAncestors` goes on
 * from there: absent from CLIs that predate it, and not read by servers that do. A request with the
 * `idempotencyKey` of a build the project already opened returns that build; the same key with a
 * different build (sha, branch, PR, merge base, trigger, device, appearance, platform, target,
 * runtime or pixel ratio) is a `conflict` (ADR 0027). Without a key every request opens a new
 * build.
 * `appearance` is absent from CLIs that predate it (ADR 0035) and reads as `null`. `platform`
 * and `pixelRatio` are absent from CLIs that predate them (ADR 0036) and read as `ios` and
 * `null`, so those builds keep the baselines and check run they had. `target`, `runtime`, `ciUrl`
 * and `cliVersion` came later still (ADR 0050), and `notMeasured` last: `''` and `null` when absent. The server opens no build
 * without a `cliVersion`: a CLI that old cannot read its answer (ADR 0055). `baselineBuildId` is
 * the build that `targus run --only-changed` left stories out against (ADR 0064): the server uses
 * it, though a newer baseline may have come since, or answers `conflict` when it cannot be one.
 */
export const CreateBuildRequest = z.object({
  sha: GitSha,
  branch: BuildLabel,
  prNumber: PositiveInteger.nullable(),
  mergeBaseSha: GitSha.nullable(),
  ancestors: z.array(GitSha).max(maxNearAncestors),
  olderAncestors: z.array(GitSha).max(maxOlderAncestors).default([]),
  trigger: BuildTrigger,
  device: BuildLabel,
  appearance: Appearance.nullable().default(null),
  platform: Platform.default('ios'),
  target: BuildTarget.default(''),
  runtime: BuildRuntime.nullable().default(null),
  ciUrl: CiUrl.nullable().default(null),
  cliVersion: CliVersion.nullable().default(null),
  pixelRatio: PixelRatio.nullable().default(null),
  notMeasured: NotMeasured.nullable().default(null),
  snapshots: perStory(CapturedSnapshot),
  baselineBuildId: identifier(64).optional(),
  idempotencyKey: IdempotencyKey.optional(),
});
export type CreateBuildRequest = z.infer<typeof CreateBuildRequest>;

/** An image of one story: the accepted one in the baseline build, or an approved one. */
export const BaselineEntry = z.object({
  storyId: z.string().min(1),
  variant: z.string().min(1),
  imageHash: ImageHash,
});
export type BaselineEntry = z.infer<typeof BaselineEntry>;

/** The most pixels that may differ from the baseline in an unchanged story (ADR 0055). */
export const MaxDiffPixels = z.number().int().nonnegative();

/**
 * `POST /api/builds` response: the new build, its baseline build and per-story baseline hashes,
 * the image hashes the server does not have yet (the CLI uploads only those), and the
 * `maxDiffPixels` the server will classify with. The CLI judges with the same limit, so it uploads
 * a diff image for every story the server will store as changed (ADR 0028).
 *
 * `approvedImages` has, for each story whose capture is neither its baseline nor approved in its
 * place, the images that were, oldest approval first: another target or pull request may have its own.
 * The CLI measures the capture against them too, the last one first, so that a pixel of noise does
 * not ask for the same review again (ADR 0056).
 */
export const CreateBuildResponse = z.object({
  build: z.object({
    id: z.string().min(1),
    number: z.number().int().positive(),
  }),
  baselineBuildId: z.string().min(1).nullable(),
  /**
   * That build again, by the number and commit people know it by. Null when there is none, and
   * absent from the answers of a server that predates it.
   */
  baselineBuild: z
    .object({ number: z.number().int().positive(), sha: GitSha })
    .nullable()
    .default(null),
  baselines: z.array(BaselineEntry),
  /**
   * At most a few per story, and only one from a server that predates several. Absent from the
   * answers of a server that predates it.
   */
  approvedImages: z.array(BaselineEntry).default([]),
  missingImageHashes: z.array(ImageHash),
  /**
   * The images whose thumbnail the server does not have and wants (ADR 0068): captures, and images
   * accepted before. Absent from the answers of a server that takes none.
   */
  missingThumbnails: z.array(ImageHash).default([]),
  maxDiffPixels: MaxDiffPixels,
});
export type CreateBuildResponse = z.infer<typeof CreateBuildResponse>;
