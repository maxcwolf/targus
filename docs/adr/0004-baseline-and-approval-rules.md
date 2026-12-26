# 0004. Baseline and approval rules

## Status

accepted, amended by [0030](0030-an-unstable-capture-never-becomes-the-baseline.md),
[0055](0055-a-few-pixels-not-a-share-of-the-image.md) and
[0056](0056-baselines-are-decided-story-by-story.md)

## Amended by

- [0030](0030-an-unstable-capture-never-becomes-the-baseline.md): rule 5 no longer treats an
  `unstable` snapshot as approved for the baseline. It is stored `approved` only so that it never
  blocks the check, so it keeps its `baseline_hash` as its accepted image, as an `error` snapshot
  does under rule 6.
- [0055](0055-a-few-pixels-not-a-share-of-the-image.md): rule 2 compares a number of differing
  pixels with a limit, not a ratio, and a capture of another size is always `changed`.
- [0056](0056-baselines-are-decided-story-by-story.md): rules 1, 2, 3 and 5. A build
  need not be successful to be a baseline, since each story keeps its own accepted image; without
  one on the merge base or before it, the branch's own last build serves. An `unchanged` story keeps
  its baseline image, not its capture. A story left out on purpose is `skipped`, not `removed`, and
  a build that lost most of its stories waits for a reviewer. An approval also covers a capture that
  matches the approved image within the limit of rule 2.

## Date

2026-11-04

## Context

Each build needs a baseline to compare against, and approvals must not force re-review every
time a PR is re-pushed or merged. Chromatic tracks per-branch baseline ancestry across
arbitrary branches; plan.md lists that as a non-goal for v1. The CLI sends `sha`, `branch`, PR
number, `mergeBase` with the default branch, and the first-parent ancestor list of the merge
base (`git rev-list --first-parent -n 100`).

## Decision

We will apply these six rules, implemented as pure functions in `packages/core`
(`resolveBaseline`, `compareSnapshot`, `buildStatus`):

1. A PR build's baseline is the most recent successful build on its merge-base commit, else
   the nearest first-parent ancestor with one.
2. A snapshot is `unchanged` when hashes match or the diff ratio is under the threshold, `new`
   when the baseline lacks the story, and `removed` when the baseline has a story the build
   lacks.
3. Approving a `changed` snapshot records an approval for that story as a `from_hash` to
   `to_hash` pair. Later builds on any branch whose snapshot matches the same pair are
   auto-approved, so re-pushing a PR does not require re-review.
4. A `main` build applies rule 3, so changes approved on a PR auto-accept on merge. Anything
   still `changed` on main is `pending` and surfaces in the UI, since it reached main without
   review.
5. The accepted image for a story in a build is `image_hash` when approved or unchanged, else
   `baseline_hash`. That is what the next build compares against.
6. A story whose render errors is stored with state `error`, keeps its previous accepted image
   as baseline, and fails the build until a later build captures it.

Approvals are stored per project, story and variant in the `approvals` table.

## Consequences

### Positive

- Baselines are deterministic and easy to explain: the merge base, or its nearest ancestor.
- Re-pushes and merges do not ask for the same review twice.
- The rules are pure, so they get the heaviest coverage, including property-based tests.

### Negative

- No per-branch baseline ancestry: a long-lived branch always compares against its merge base.
- A hash pair approval is global to the project, so an identical change on another branch is
  approved without a second look.
- The CLI sends only 100 first-parent ancestors, so the fallback search is bounded.

## Alternatives considered

- **Chromatic-style per-branch baseline ancestry.** Deferred as a v1 non-goal for simplicity.
