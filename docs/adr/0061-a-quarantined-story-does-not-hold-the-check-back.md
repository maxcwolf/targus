# 0061. A quarantined story does not hold the check back

## Status

accepted

## Date

2026-12-26

## Context

A story that does not look the same twice fails or blocks pull requests that have nothing to do with
it. Without a way to set it aside, a team learns to approve without looking, or makes the check
optional. ADR 0050 made a table for it, `quarantined_stories`, and ADR 0056 the rule for counting:
a quarantined story that would hold the check back is counted as `quarantined` and as nothing else.
Nothing wrote the table yet.

A build stores its tally (ADR 0013), so a quarantine that begins or ends makes the tallies of builds
that already have results wrong. Counting one
again costs a few queries and a call to GitHub, of which a Worker on the free plan may make 50 a request.

## Decision

### What is quarantined, and by whom

A story on one platform, in every target and on every branch. Somebody who may review may quarantine
it, from any snapshot of it (`PUT /api/snapshots/:id/quarantine`), and release it. A reason is required.
Who, when and why is shown wherever the story is. When two people quarantine a story, the first one's
reason stays; whoever gave it can change it.

The table has a row per variant, since only the large text may be what is flaky. But a clock runs in
light and in dark, so the review app offers to quarantine the story's other variants in the build too,
and does unless told otherwise. The rows written together, at the same `created_at`, are one
quarantine: listed as one story, changed and released together.

It ends only by releasing it. Nothing is quarantined, or released, by itself.

### What stays the same

The story is captured, compared and stored as any other, and can be approved or denied. An approved
change of it is an ordinary approved change.

Approve-all, and a run with `--auto-accept-changes` (ADR 0058), leave the change of a quarantined story
undecided. "Approve everything that waits" does not mean a story nobody waits for, and a random
frame of a flaky story must not become its baseline. A removal that waits to be confirmed (ADR 0056)
is not set aside by a quarantine, so approve-all confirms it.

### Builds that already have results

After a change of the quarantine, builds are counted again, by the guarded commit that a review
uses with a decision on no story:

- The build of the snapshot, before the request is answered.
- Up to five others that the story holds back, the newest first, out of the platform's last 100 builds.
  Best effort: a failure is logged as `quarantine_not_applied`.
- Not one that a newer build of its branch or pull request and target has replaced, the build of the
  snapshot included. Otherwise a story that is released because it is fixed would ask for a review of the
  builds from before the fix.
- Any other build when its snapshots are read, if what decides its check is not what those snapshots
  and the quarantine give. That is compared only when a story is, or was, counted as quarantined, so
  that no build is changed for having been counted by an older version.

The check of each is sent as after a review (ADR 0059). Whoever only opened a build does not wait for
GitHub: the host sends that check after the answer (`defer`, on Cloudflare `waitUntil`). If that fails,
the check stays due.

The quarantine is read inside the commit loop, after the version of the build. Results that are being
stored while it changes are compared with it once more afterwards. So neither side misses the other.

### The hint

`GET /api/snapshots/:id/flakiness` looks at the story in the last 50 builds of its platform. The page
says "Looks flaky" when it was `unstable`, or went back to a look it had before on the same branch or
pull request, twice or more together. Once is not enough: reverting a commit does that.

A clock never goes back to an earlier look, and most pull requests have a build or two. So the page
also says it when the story differs from one baseline on three branches or pull requests, on each in
another way. Two changes are the same one with some noise unless their distances from the baseline, in
pixels, are further apart than an unchanged story may differ (ADR 0055). That is a lower bound, so
the hint is missed at times rather than given for one change that many pull requests show.

A quarantined story says in how many of those builds it differed from its baseline, and in how many of
the newest it did not: that is what tells whether to release it.

### In reports

The status of a build leaves set-aside stories out, so `targus run` does not fail for them. The JUnit
report has them as skipped, with the reason.

## Consequences

### Positive

- One flaky story no longer teaches a team to approve without looking.
- It needs no migration and no job.

### Negative

- A quarantined story can break for real without anybody being asked. The count in the check, on the
  build and on the project's page is what reminds of it.
- A build that is not among the five newest keeps its old check until somebody opens it, or pushes.
  Several targets of one pull request are several builds.
- Reading the snapshots of a build can write and call GitHub, though only once after a change.
- The hint costs one query per snapshot page.

## Alternatives considered

- **Quarantine for some days, then release by itself.** The story is as flaky as before, and the check
  goes red for whoever pushes next.
- **Quarantine flaky stories automatically.** A change that is made, reverted and made again looks the
  same as noise. A person decides; targus says what it saw.
- **One quarantine per target or branch.** A clock runs on a tablet and on every branch alike.
- **Always every variant.** A long word that wraps now and then with large text would take the check from
  the default look too.
- **Count when a build is read, and store no tally.** ADR 0013 avoids it for the lists and checks, which
  read many builds.
- **A `skip` parameter in the code.** It exists ([story parameters](../reference/story-parameters.md)),
  but the story is then not captured, and turning it on needs a commit in every branch.
