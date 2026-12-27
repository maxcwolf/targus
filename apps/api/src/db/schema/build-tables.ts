import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { projects } from './project-tables.ts';
import { platforms } from './values.ts';

// What CI publishes: builds, their snapshots and images, and the approvals reviewers gave.

/** Values of `builds.status`; mirrors `BuildStatus` in @targus/core. */
const buildStatuses = ['in_progress', 'pending', 'accepted', 'denied', 'passed', 'failed'] as const;
/** Values of `snapshots.state`; mirrors `SnapshotState` in @targus/core. */
const snapshotStates = [
  'unchanged',
  'changed',
  'new',
  'removed',
  'unstable',
  'error',
  'skipped',
] as const;
/** Values of `snapshots.skip_reason`; mirrors `SkipReason` in @targus/core. */
const skipReasons = ['parameter', 'filter', 'unaffected'] as const;
/** Values of `snapshots.review`; mirrors `ReviewState` in @targus/core. */
const reviewStates = ['pending', 'approved', 'denied'] as const;

export const builds = sqliteTable(
  'builds',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    number: integer('number').notNull(),
    sha: text('sha').notNull(),
    branch: text('branch').notNull(),
    prNumber: integer('pr_number'),
    mergeBaseSha: text('merge_base_sha'),
    baselineBuildId: text('baseline_build_id'),
    trigger: text('trigger', { enum: ['pr', 'main'] }).notNull(),
    device: text('device').notNull(),
    // The light or dark mode the CLI pinned before capturing (ADR 0035). Null for builds opened
    // by a CLI that predates it.
    appearance: text('appearance', { enum: ['light', 'dark'] }),
    // What the build was captured on (ADR 0036): baselines, check runs and the library are per
    // platform. Builds opened before the column, or by a CLI that does not send it, are `ios`.
    platform: text('platform', { enum: platforms }).notNull().default('ios'),
    // Which of the platform's captures this is, such as `dark` or `ipad`; '' for a project with one.
    // With the platform it keeps baselines, checks and libraries apart (ADR 0050).
    target: text('target').notNull().default(''),
    // The system the build ran on, such as `iOS 26.0`. This, `ci_url` and `cli_version` are null
    // when the CLI did not say.
    runtime: text('runtime'),
    ciUrl: text('ci_url'),
    cliVersion: text('cli_version'),
    // Device pixels per point or CSS pixel of the captures; null when the CLI did not say.
    pixelRatio: real('pixel_ratio'),
    // Why stories taller than the screen are cut off in all of the build (ADR 0071); null if not.
    notMeasured: text('not_measured'),
    status: text('status', { enum: buildStatuses }).notNull(),
    checkRunId: integer('check_run_id'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
    // Bumped by every review write. A review commits only if it is still the version it read
    // the snapshots at, so its tally is never computed from a stale copy (ADR 0013).
    reviewVersion: integer('review_version').notNull().default(0),
    // The persisted `SnapshotTally` of core, so the builds list and the build page derive the
    // status and counts without reading snapshots.
    pendingCount: integer('pending_count').notNull().default(0),
    deniedCount: integer('denied_count').notNull().default(0),
    unchangedCount: integer('unchanged_count').notNull().default(0),
    changedCount: integer('changed_count').notNull().default(0),
    newCount: integer('new_count').notNull().default(0),
    removedCount: integer('removed_count').notNull().default(0),
    unstableCount: integer('unstable_count').notNull().default(0),
    errorCount: integer('error_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    // Stories that would hold the check back but are quarantined; no other count has them.
    quarantinedCount: integer('quarantined_count').notNull().default(0),
    // How many of the removed stories are up to a reviewer to confirm, whatever was decided.
    removalsToConfirm: integer('removals_to_confirm').notNull().default(0),
    // How many of the skipped ones --only-changed left out as not affected (ADR 0064).
    unaffectedCount: integer('unaffected_count').notNull().default(0),
    // The build holds only some of the project's stories on purpose, the rest being `skipped`.
    partial: integer('partial', { mode: 'boolean' }).notNull().default(false),
    // The first build of its platform and target on the default branch, whose stories became the
    // baseline without a review.
    firstBuild: integer('first_build', { mode: 'boolean' }).notNull().default(false),
    // When the server gave up on a build whose results never came. Null for every other build.
    abandonedAt: integer('abandoned_at', { mode: 'timestamp_ms' }),
    // When retention deleted the snapshots of its unchanged stories (ADR 0060). Such a build is no
    // baseline: the stories it lost would all look new.
    prunedAt: integer('pruned_at', { mode: 'timestamp_ms' }),
    // Since when GitHub may show an older state of the build's check than the stored one: written with
    // every change of the build, moved on by a failed attempt, null once GitHub has it (ADR 0059).
    checkDueAt: integer('check_due_at', { mode: 'timestamp_ms' }),
    // SHA-256 of the build's story-details document in the file store; null when it sent none.
    storiesHash: text('stories_hash'),
    // As `storiesHash`, for the gzipped list of the modules the stories were bundled from.
    modulesHash: text('modules_hash'),
    // The CLI's key for this build, so a retried `POST /api/builds` returns this build instead
    // of opening another (ADR 0027). Null for a build opened without one.
    idempotencyKey: text('idempotency_key'),
    // SHA-256 of the results request that completed this build, so a resend of the same body
    // is answered as the first was instead of with a conflict (ADR 0031). Null while
    // `in_progress`, and for builds completed before the column existed.
    resultsDigest: text('results_digest'),
  },
  (table) => [
    // Covers the project_id foreign key and the baseline lookup by project and sha.
    index('builds_project_sha_idx').on(table.projectId, table.sha, table.createdAt),
    uniqueIndex('builds_project_number_unique').on(table.projectId, table.number),
    index('builds_baseline_build_id_idx').on(table.baselineBuildId),
    // The newest builds of a branch, per platform and target: the library, the first-build check and
    // "build N is newer" read a few rows however many builds the project has.
    index('builds_branch_platform_target_idx').on(
      table.projectId,
      table.branch,
      table.platform,
      table.target,
      table.number,
    ),
    // The newest build of a pull request on each platform and target, for the comment on it.
    index('builds_pr_idx')
      .on(table.projectId, table.prNumber, table.platform, table.target, table.number)
      .where(sql`${table.prNumber} IS NOT NULL`),
    // Builds still waiting for results, oldest first, to find the ones whose run died. Partial, so
    // it holds only those, and used only by a query that says `status = 'in_progress'`
    // literally, not through a bound parameter.
    index('builds_in_progress_created_at_idx')
      .on(table.createdAt)
      .where(sql`${table.status} = 'in_progress'`),
    // Builds whose check GitHub has to be told of, longest waiting first. Partial, so it holds few.
    index('builds_check_due_at_idx')
      .on(table.checkDueAt)
      .where(sql`${table.checkDueAt} IS NOT NULL`),
    // One build per key and project. SQLite treats NULLs as distinct, so unkeyed builds never
    // collide; the D1 adapter names these columns in `ON CONFLICT`.
    uniqueIndex('builds_project_idempotency_key_unique').on(table.projectId, table.idempotencyKey),
  ],
);

export const snapshots = sqliteTable(
  'snapshots',
  {
    id: text('id').primaryKey(),
    buildId: text('build_id')
      .notNull()
      .references(() => builds.id),
    /**
     * The build's project, copied so that a story's history has an index of its own. Null in a row
     * older than the column that history does not show (`unchanged`): never filter other queries by it.
     */
    projectId: text('project_id'),
    storyId: text('story_id').notNull(),
    variant: text('variant').notNull(),
    /** Storybook component title and story name, if the capture knew them. */
    title: text('title'),
    name: text('name'),
    imageHash: text('image_hash'),
    width: integer('width'),
    height: integer('height'),
    baselineHash: text('baseline_hash'),
    diffHash: text('diff_hash'),
    diffRatio: real('diff_ratio'),
    /** Differing pixels, and the colour tolerance and anti-aliasing rule they were counted with. */
    diffPixels: integer('diff_pixels'),
    diffThreshold: real('diff_threshold'),
    diffIncludeAntiAliasing: integer('diff_include_anti_aliasing', { mode: 'boolean' }),
    /** JSON `IgnoredRegion[]` of core: what the diff left out. Null for none. */
    ignoredRegions: text('ignored_regions'),
    /** JSON `Clipped` of core: what the image does not show of the story. Null when it shows all. */
    clipped: text('clipped'),
    state: text('state', { enum: snapshotStates }).notNull(),
    review: text('review', { enum: reviewStates }).notNull(),
    reviewedBy: text('reviewed_by'),
    reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }),
    /** Every pixel is the same colour (plan.md section 5.1, capture hygiene). */
    blank: integer('blank', { mode: 'boolean' }).notNull().default(false),
    /** The render error of an `error` snapshot (ADR 0004, rule 6). */
    error: text('error'),
    /**
     * Why the run did not capture the story: of a `skipped` snapshot, or of one that still waits from
     * an earlier build. Null for a story that was captured, or is gone.
     */
    skipReason: text('skip_reason', { enum: skipReasons }),
    /** A `removed` snapshot that a reviewer has to confirm, or has confirmed (ADR 0056). */
    confirmRemoval: integer('confirm_removal', { mode: 'boolean' }).notNull().default(false),
    /** The approved image the capture passed as; see core's `Snapshot`. */
    matchedApprovalHash: text('matched_approval_hash'),
  },
  (table) => [
    // Covers the build_id foreign key and "snapshots of a build".
    uniqueIndex('snapshots_build_story_variant_unique').on(
      table.buildId,
      table.storyId,
      table.variant,
    ),
    // A story's history in its project. Partial, so the rows most builds are made of cost no index
    // write. `inStoryHistory` is the same condition for the query, which must repeat it word for word.
    index('snapshots_story_history_idx')
      .on(table.projectId, table.storyId, table.variant)
      .where(sql`${table.state} NOT IN ('unchanged', 'skipped')`),
    // No hash indexes: image access is scoped by project_images (ADR 0014), never by a snapshot
    // lookup, so indexing image_hash, baseline_hash or diff_hash would only slow every write.
  ],
);

export const approvals = sqliteTable(
  'approvals',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    storyId: text('story_id').notNull(),
    variant: text('variant').notNull(),
    /** Null when a `new` story was approved. */
    fromHash: text('from_hash'),
    toHash: text('to_hash').notNull(),
    approvedBy: text('approved_by').notNull(),
    approvedAt: integer('approved_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    // An approval's identity, so a hash pair is approved at most once. Also covers the
    // project_id foreign key and the carry-forward match (plan.md section 6, rule 3).
    uniqueIndex('approvals_identity_unique').on(
      table.projectId,
      table.storyId,
      table.variant,
      table.fromHash,
      table.toHash,
    ),
    // SQLite treats NULLs as distinct in a unique index, so the index above never stops a second
    // approval of a `new` story (from_hash NULL). This one does.
    uniqueIndex('approvals_new_story_identity_unique')
      .on(table.projectId, table.storyId, table.variant, table.toHash)
      .where(sql`${table.fromHash} IS NULL`),
  ],
);

/** Metadata of every PNG in R2, so "which hashes are missing" is one D1 query. */
export const images = sqliteTable(
  'images',
  {
    hash: text('hash').primaryKey(),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastReferencedAt: integer('last_referenced_at', { mode: 'timestamp_ms' }).notNull(),
  },
  // The images unused for longest, which retention looks at first (ADR 0060).
  (table) => [index('images_last_referenced_at_idx').on(table.lastReferencedAt)],
);

/**
 * Which project uploaded which image. `images` is shared by every tenant (the bytes are
 * content-addressed), so this table is what scopes it (ADR 0014): a project may read a hash, or
 * name it in its results, only after sending the bytes itself. Knowing a hash proves nothing.
 * The primary key covers the project_id foreign key and what a project's token asks; the index on
 * hash answers "who uploaded this image" for a reviewer without a read per tenant.
 */
export const projectImages = sqliteTable(
  'project_images',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    hash: text('hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    /** The project's file (`project_files`) with a small version of the image (ADR 0068). */
    thumbnailHash: text('thumbnail_hash'),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.hash] }),
    index('project_images_hash_idx').on(table.hash),
  ],
);
