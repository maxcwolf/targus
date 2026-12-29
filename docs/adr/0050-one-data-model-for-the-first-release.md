# 0050. One data model for the first release's features

## Status

accepted, amended by [0056](0056-baselines-are-decided-story-by-story.md) and
[0063](0063-what-each-channel-was-last-told.md)

## Amended by

`target` now chooses the baselines, `StoryResult` still refuses `skipped` because skipped stories have
a list of their own (`SubmitResultsRequest.skipped`), and `quarantined_stories` is read when a build is
counted ([ADR 0056](0056-baselines-are-decided-story-by-story.md)).

`project_webhooks` is used, beside a new table `notifications`
([ADR 0063](0063-what-each-channel-was-last-told.md)).

## Date

2026-12-26

## Context

The features planned for the first release (several tokens per project, targets, skipped stories,
comments, webhooks, quarantine, published Storybooks) each need tables or columns, and so do
several fixes. They are built at the same time, on branches of their own. A migration has a number
and a snapshot of the whole schema, so two branches that each add one conflict in both databases
(ADR 0044), and each migration applied to production is a chance to get the deploy order wrong.

The present schema also has faults that only a schema change can fix:

- `orgs.github_org` is unique, but a login is not an identity: accounts are renamed and logins are
  taken over (ADR 0024). The account id, which is one, is not unique.
- `projects.repo` is compared exactly, while GitHub ignores case.
- A project has one token, kept in its own row, which cannot be replaced or revoked.
- A story's history reads every build of the project, because `snapshots` has no index for it.

## Decision

We will add everything those features need in one migration per database
(`migrations/0012_foundation_data.sql`, `migrations-postgres/0001_foundation_data.sql`), ahead of
the features. The tables are in `src/db/schema/` and `src/postgres/schema/`, one file per area;
`schema.ts` in each place exports them all and stays the file others import.

**Organizations.** `orgs` is unique on `github_account_id`. `github_org` is the login last seen: it
is indexed, looked up without regard to case, and no longer unique. An account id belongs to one
row; `setOrgAccountId` leaves it with the row that has it.

**Projects.** A repository, ignoring case, has one project that is not deleted
(`projects_repo_lower_unique`, partial). `deleted_at` marks a deleted project, and no lookup finds
one. `max_diff_pixels` and `pr_comments` are settings for later features.

**Tokens.** `project_tokens` holds any number of tokens per project: a name, the SHA-256, the last
four characters (`hint`), who made it, and when it was last used and revoked. The API authenticates
from this table only. The migration copies each project's token into it, under the project's id and
the name `Default`, with no hint, since only the hash was stored. `projects.token_hash` is now
nullable and never read. We keep the column because the Worker that is live while the migration runs
still authenticates with it, and so would that Worker after a rollback: revoking a token therefore
clears its hash there too. A later migration drops the column.

**Builds.** `target` names one of several captures of a platform (`dark`, `ipad`), '' for the only
one. It is stored, returned and compared on a replayed `idempotencyKey` (ADR 0027), as is
`runtime`. It does not choose baselines yet: the baselines change that makes it do so also adds it
to those queries, which `builds_branch_platform_target_idx` is made for. `ci_url` (http or https
only), `cli_version`, `partial`, `first_build`, `abandoned_at`, `stories_hash` and `skipped_count`
are stored for the features that set them.

**Snapshots.** A new state, `skipped`, means the build left the story out on purpose, with a
`skip_reason`. It has no image, needs no review and keeps its baseline, where a `removed` story is
gone. Until the server can classify one, `StoryResult` refuses the state, because a result without
an image would be stored as `removed`. What the diff measured is stored too: `diff_pixels`,
`diff_threshold`, `diff_include_anti_aliasing` and `ignored_regions`.

`snapshots.project_id` repeats the build's project, so that a story's history is one index read.
`snapshots_story_history_idx` leaves out the states `unchanged` and `skipped`, which history does not
show: D1 bills every index entry written, and almost every snapshot is unchanged. SQLite uses a
partial index only when the query repeats its condition as literals, so the history query does. For
the same reason the migration fills in `project_id` only for the other states: D1's free plan writes
100,000 rows a day, for every tenant together.

**New tables.** `comments` (a thread is a comment and its replies through `parent_id`; the platform,
story and variant are repeated so a story's comments are found without its snapshot),
`project_webhooks`, `quarantined_stories` (keyed by project, platform, story and variant),
`project_files` (who uploaded which file, as `project_images` is for images, ADR 0014) and
`storybooks` (a published Storybook, unique per commit and manifest; ADR 0052 adds the branch). Nothing reads or writes them
yet.

**Contracts.** Every new field in core is optional or has a default, so an older CLI and a newer
server, or the reverse, still understand each other. [ADR 0055](0055-a-few-pixels-not-a-share-of-the-image.md)
breaks with this once: a CLI from before it, which sends no `cliVersion`, is told to upgrade before a
build is opened. `FeatureFlags` is parsed the same way: a flag
the server does not name takes its default, and one the page does not know is dropped, so a page
loaded before a deploy keeps working after it (ADR 0048).

**Applying it.** The migration goes first, then the Worker, in this order:

1. Run the query at the top of the migration. It must return no repository; if two projects name one
   in different cases, their owner chooses which stays. Otherwise the migration fails and changes
   nothing.
2. Apply the migration. The old Worker keeps serving reviews and builds. It cannot create a project
   until the new one is deployed, because it names `orgs.github_org` as a unique key.
3. Deploy the Worker.
4. Run the migration's `UPDATE snapshots SET project_id` again, for the results the old Worker
   stored in between. Until then those are missing from story history.

**Rolling back** to the Worker before this one needs no change to the tables, but it reads tokens
from `projects.token_hash`, which is empty for a project created since. Fill it in first, or the CI
of those projects is refused:

```sql
UPDATE projects SET token_hash = (
  SELECT token_hash FROM project_tokens
  WHERE project_id = projects.id AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1
) WHERE token_hash IS NULL AND deleted_at IS NULL;
```

That Worker knows one token per project, so any other token of a project is refused until the new
Worker is back.

## Consequences

### Positive

- The features can be built side by side without a migration each, and production is migrated once.
- A token can be replaced without a gap, once there is a route for it.
- A story's history costs its own changes to read, not every build of the project.
- `src/repositories/foundation.migration.test.ts` and `test/postgres/foundation.migration.test.ts`
  run the migration on existing rows, and `query-plans.test.ts` fails when a query stops using the
  index made for it.

### Negative

- Columns and tables exist before the code that uses them. One that turns out wrong costs another
  migration, and one that is never used has to be removed.
- `snapshots.project_id` can be null (unchanged rows older than the column, and rows of the old
  Worker before step 4), so only story history may filter by it. It repeats what `builds` says; a
  build never changes project, so it cannot go stale.
- An org row whose account id is unknown can have the same login as another. Creating a project
  takes the oldest, as the only one there was before.
- An account that was renamed can keep a second org row, which cannot store the account id. Access to
  its projects is still checked against the right account, but the id is read from GitHub each time,
  until the two rows are made one.
- The digest that makes a results submission safe to retry (ADR 0031) covers the new fields. A
  submission stored by the old Worker and sent again to the new one is a `conflict`; the build is
  complete all the same.

## Alternatives considered

- **A migration per feature.** The usual way, and right once the features are no longer built at
  once. Here every branch would renumber its migration, and regenerate its snapshot, each time
  another one lands.
- **Drop `projects.token_hash` now.** The live Worker reads it on every CLI request, so builds would
  fail between the migration and the deploy.
- **Let drizzle-kit rebuild `projects`.** It is how SQLite makes a column nullable, but it needs
  foreign keys off, which D1 does not allow in a migration. The column is replaced by a nullable
  copy instead.
- **An index on `snapshots` for every state.** Simpler to query, at one more billed write for every
  snapshot of every build.
