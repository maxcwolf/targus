import { z } from 'zod';

import { identifier, readableText, storable } from './text.ts';

/** What started a build: a pull request or a push to the default branch. */
export const BuildTrigger = z.enum(['pr', 'main']);
export type BuildTrigger = z.infer<typeof BuildTrigger>;

/**
 * Lifecycle and review outcome of a build, matching the status chips in plan.md section 5.3.
 * `in_progress` while the CLI is still uploading, `failed` when capture failed.
 */
export const BuildStatus = z.enum([
  'in_progress',
  'pending',
  'accepted',
  'denied',
  'passed',
  'failed',
]);
export type BuildStatus = z.infer<typeof BuildStatus>;

/**
 * Statuses whose images may serve as a baseline: everything a reviewer has signed off
 * (plan.md section 6, rule 1). `resolveBaseline` and the API's SQL baseline query both use it.
 */
export const baselineBuildStatuses = [
  'passed',
  'accepted',
] as const satisfies readonly BuildStatus[];

/**
 * The light or dark mode the device was in when the build was captured (ADR 0035). The CLI pins
 * it before the first story, `light` unless `--appearance` says otherwise.
 */
export const Appearance = z.enum(['light', 'dark']);
export type Appearance = z.infer<typeof Appearance>;

/**
 * What a build was captured on (ADR 0036). Each platform of a project has its own baselines,
 * check run and library. A build opened by a CLI that predates the field is `ios`.
 */
export const Platform = z.enum(['ios', 'android', 'web']);
export type Platform = z.infer<typeof Platform>;

/**
 * Device pixels per point (iOS, Android) or per CSS pixel (web) of a build's captures, which the
 * review UI divides by for its actual-size view (ADR 0036). No device in use goes above 4.
 */
export const PixelRatio = z.number().positive().max(4);

/** The longest `target` or `runtime`: both are names people read in a list. */
const maxNameLength = 64;

/**
 * Which of a platform's captures a build is, such as `dark` or `ipad`, for a project that captures
 * one platform more than once; '' for the only one (ADR 0050). Not the device: that may change
 * from build to build of the same target.
 */
export const BuildTarget = z.string().max(maxNameLength).regex(storable.pattern, storable.message);

/** The system a build was captured on, such as `iOS 26.0`. */
export const BuildRuntime = identifier(maxNameLength);

/** The version of the CLI that opened a build. */
export const CliVersion = identifier(maxNameLength);

/**
 * Why the app of a build could not be measured, such as a `@targus/react-native` that is too old:
 * its stories that are taller than the screen are cut off, and nobody knows which (ADR 0071).
 */
export const NotMeasured = readableText(500);

/** The CI job a build came from. The review UI links to it, so nothing but http and https. */
export const CiUrl = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .regex(storable.pattern, storable.message);

/** A full 40-character git commit sha, lowercase hex. */
export const GitSha = z.string().regex(/^[0-9a-f]{40}$/, 'expected a full 40-character git sha');

/**
 * One CI run of one project, as stored in the `builds` table. The fields with a default are absent
 * from the answers of a server that predates them.
 */
export const Build = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  number: z.number().int().positive(),
  sha: GitSha,
  branch: z.string().min(1),
  prNumber: z.number().int().positive().nullable(),
  mergeBaseSha: GitSha.nullable(),
  baselineBuildId: z.string().min(1).nullable(),
  trigger: BuildTrigger,
  device: z.string().min(1),
  /** Null for a build opened by a CLI that did not pin the appearance. */
  appearance: Appearance.nullable(),
  platform: Platform,
  target: BuildTarget.default(''),
  /** This, `ciUrl` and `cliVersion` are null when the CLI did not say. */
  runtime: BuildRuntime.nullable().default(null),
  ciUrl: CiUrl.nullable().default(null),
  cliVersion: CliVersion.nullable().default(null),
  /** Null when the CLI did not report it; `displayPixelRatio` then assumes the platform's. */
  pixelRatio: PixelRatio.nullable(),
  /** Null when the app could be measured, or the CLI did not say. */
  notMeasured: NotMeasured.nullable().default(null),
  status: BuildStatus,
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  /** The build's `targus/<platform>` GitHub check run, or null when none was created. */
  checkRunId: z.number().int().positive().nullable(),
  /**
   * `--filter` or `--limit` left stories out, which are `skipped`, not `removed`. Leaving out the
   * ones a change cannot have affected does not make a build partial (ADR 0064).
   */
  partial: z.boolean().default(false),
  /** The first build of its platform and target, whose stories became the baseline unreviewed. */
  firstBuild: z.boolean().default(false),
  /** When the server gave up waiting for the build's results; null for every other build. */
  abandonedAt: z.iso.datetime().nullable().default(null),
  /** When the snapshots of its unchanged stories were deleted for their age; null while it has all. */
  prunedAt: z.iso.datetime().nullable().default(null),
});
export type Build = z.infer<typeof Build>;
