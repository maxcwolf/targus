# 0056. Baselines are decided story by story

## Status

accepted, amended by [0059](0059-a-review-reaches-later-builds-and-its-check-is-owed.md) and
[0061](0061-a-quarantined-story-does-not-hold-the-check-back.md)

## Date

2026-12-26

## Context

ADR 0004 picks a baseline build and takes every story's accepted image from it. Only a build that
was `passed` or `accepted` could be that build. In use this went wrong in several ways:

- **One story held back all others.** With one story that throws on `main`, no build of `main` was
  ever signed off. Later pull requests were compared with an ever older build, or with nothing, and
  the library was empty.
- **Small differences added up.** An `unchanged` story handed its own capture on as the next
  baseline. A few pixels a build could move a story anywhere unseen, and an approval recorded for
  the image before no longer matched the pair.
- **The first build was no baseline** until somebody had approved every story, one by one, although
  there was nothing to compare them with.
- **A story left out looked like a deleted one.** The server was not told about `skip`, stored the
  story as `removed`, and forgot its baseline.
- **Most stories could vanish with a green check.** A broken `stories` glob that still finds one
  story makes a build with everything else `removed`, which needs no review.
- **Two captures of one platform fought over one check.** A dark and a light build of a commit, or
  one from a phone and one from a tablet, wrote the same `targus/ios` status, and the last won.
- **A pull request whose starting point was never built** showed every story as new on each push.
- **An approval was lost** when the approved look was captured again with one pixel different.

## Decision

### Which build is the baseline

`canBeBaseline` in core says whether a build can serve. A build with results, not abandoned, can when
it is signed off, or was itself compared with a baseline, or has a new or changed story that was
approved. Its status does not matter: `acceptedImageHash` answers for each story, so a story that
errored, was denied or still waits keeps the image it had.

`resolveBaseline` takes the nearest commit that has such a build: the merge base, then its
first-parent ancestors. The CLI names 2,000 of them: 100 in `ancestors`, which is all a server took
before, and the others in `olderAncestors`, which are only looked up when none of the first has a build.
In a repository where targus runs for some changes only, the last build can be hundreds of commits back. On one commit a whole build goes before a partial one, then a signed-off
build before another, then the newest.

When none of those commits has one, the baseline is the latest build of the same line: the same pull
request, or the same branch. What was approved there is then not asked for again. Approving a change
measured against such a build also records the story as approved from nothing (`null` to the image),
because that is how it looks to the build of `main` after the merge. Denying withdraws both.

"Latest" on a line goes by when a commit was first built, so running CI again on an old commit does
not make it the latest. The library reads the latest baseline of the default branch the same way, and
leaves out pull requests, whose branch may have the same name in a fork.

### What a story's accepted image is

The accepted image moves only when somebody accepts one:

| State                             | Accepted image                                            |
| --------------------------------- | --------------------------------------------------------- |
| `changed`, `new`                  | the capture once approved, until then the baseline (none) |
| `unchanged`                       | the baseline, not the capture                             |
| `unstable`, `error`, `skipped`    | the baseline                                              |
| `removed`                         | none, or the baseline while the removal is unconfirmed    |

### Scope

Baselines, the library, the check and the search for a commit's newest build are per platform **and
target** (`builds.target`, ADR 0050). The check of a build with a target is `targus/ios (dark)`; one
without keeps `targus/ios`. `targus run` takes it from `--target` or the config file. Without either, a
dark capture has the target `dark`, so that a light and a dark run of one commit never share anything.

The device is not part of the scope, so a new phone keeps the baselines and shows what it changed.
When a commit has builds of several devices in one scope, its check adds up the newest build of each,
and links to the one that needs somebody most. A partial build takes the place of the ones that finished
before it, since it has what waited in them; one that finishes after it counts beside it. Two appearances count as two devices there, for a CLI
that predates the target.

### The first build

The first whole build of the default branch in a scope that has no baseline has nothing to compare
with. Its `new` stories are approved by `targus` as it is stored, with their approvals, and the check
says "First build: 42 snapshots are now the baseline". A story that errored there is not. On a pull
request nothing is accepted without a reviewer; the check says "No baseline yet: 42 new snapshots
awaiting review".

### Stories that are not there

- **Skipped.** `SubmitResultsRequest.skipped` lists each story left out on purpose and why:
  `parameter`, `filter` or `unaffected`. It is stored as `skipped` with its baseline. A reason other
  than `parameter` makes the build `partial` (since ADR 0064, only `filter` does). Skipped stories do
  not count as removed.
- **Left out while it waits.** The new build decides the check, so what waited must wait in it too, or
  leaving out a denied story would turn the check green. A story left out by `filter` that is `changed`,
  `new` or `error` and not approved in the build before, on the same line and device, is stored as it is
  there, `pending`, with `skipReason` set. So is one left out by `parameter` when that build is of the
  same commit. On a new commit `parameter` says something about the code, and ends the wait.
  `unaffected` always does: the story was proved to be as in a baseline that is accepted, which the
  build before may not have been compared with. `autoAccept` does not approve such a story, and `--only-changed` does not carry it over.
- **Removed.** Still needs no review, but the check says how many: "No visual changes, 2 removed".
- **Mass removal.** When a build loses more than 5 stories and more than half of the baseline's, the
  removed ones are `pending` and a reviewer decides. Denied or undecided, they stay in the baseline, and
  the next build asks again about each that is still gone, however few there are. Otherwise approving
  some of them would let the rest pass. `confirmRemoval` marks such a removal, also once it is decided,
  so that it can be taken back.
  A confirmed removal is an approval like any other, from the baseline image to `removedImageHash`
  (64 zeros, which is no file's hash), so the merge does not ask again.

### An approved look, captured again

`POST /api/builds` also returns `approvedImages`: for a captured story that is not its baseline, the
images that were last approved in place of that baseline, five at most. They can be several, as an
approval says nothing about where it was given: a new story looks different on a phone and a tablet,
and two pull requests may change one story. The newest comes last, because a CLI from before there were
several takes the last. The CLI compares the capture with them too, the newest first, until one matches.
When one does under the same rule that makes a story `unchanged`, the result names that image in
`matchedApprovalHash`, and the server stores the story as `changed` and approved. An `unstable` story
that matches keeps the approved image as its baseline. The server checks that the approval stands.
It then keeps `matchedApprovalHash` with the snapshot, whatever becomes of the approval, and an approval
of either image covers the snapshot. So undoing the approval of the image makes the snapshot wait again,
and approving it again settles it, at once or when the build is owed the review (ADR 0059).
Denying a capture that was approved this way withdraws the approval of the image it matched too.
Otherwise the next capture would match it again, and the denial would last for one build.
A snapshot from before the column has none. For those the image is taken to be the one approved last when
the build was opened, which was the only one offered then. That guess can only take a review away: a
build that is owed one keeps it for an approval of the capture or of the image that is stored, no other.

### The check

- It is worked out from what is stored, when results arrive and after each review. The sender reads
  again after the call to GitHub, and sends again while the state differs, five times at most.
- After a build's results are stored, approvals are read a second time. One given in between is
  applied, where before both sides could miss it.
- A quarantined story (`quarantined_stories`) that would hold the check back is counted as
  `quarantined` instead, in `builds.quarantined_count`. The check says how many. Its review, state
  and baseline are as for any other story. Nothing writes that table yet.

## Consequences

### Positive

- A broken, denied or undecided story costs only itself.
- A project has baselines and a library after its first run on `main`.
- Images nobody accepted are never compared with, whatever noise a build had.
- A dark mode or tablet capture can have its own baselines and its own required check.

### Negative

- `findBaselineForShas` and `findLatestBaselineOnLine` are longer than the queries they replace. They
  exist in core, for D1, for Postgres and in the test double, and one table of cases
  (`baselineResolutionCases`) and one contract suite hold the four together.
- A project that already captured in dark only gets a new target, so its next build of `main` is a first
  build, and branch protection has to name `targus/ios (dark)`.
- The first build of `main` is accepted unseen. If a story is wrong there, nobody is asked about it.
- A capture that matches an approved image within the pixel limit is accepted, and compared with
  from then on, though it is not the exact image the reviewer saw. It is always measured against
  the reviewed image itself, so it is never further from it than the limit.
- With the pull request's own last build as the baseline, a push shows only what changed since then,
  not the whole pull request. The build page says so.
- A deployed project that has a build of `main` with undecided stories changes baseline on its next
  run, and the images of `unchanged` stories step back to the one last accepted.

## Alternatives considered

- **Per-branch baselines, as Chromatic has.** A branch's accepted images would carry on to its next
  push. Approvals by image pair already do that, and also survive a squash merge.
- **Leave the first build to be approved by hand.** Everybody pressed "Approve all" without looking,
  or did not know they had to, and wondered why every pull request was all new.
- **Put the device in the scope.** A CI image with a new simulator would then lose every baseline.
- **Accept a match with an approved image only when no pixel differs.** That is the hash pair rule
  that already existed, and it is what made a story that never quite holds still ask for a review on
  each push.
- **Refuse a build that lost most of its stories.** Deleting a package does that on purpose. A
  reviewer can tell the two apart, the server cannot.
