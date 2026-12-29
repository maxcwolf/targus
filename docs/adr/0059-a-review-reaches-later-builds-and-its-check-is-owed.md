# 0059. A review reaches later builds, can be undone, and its check is owed until sent

## Status

accepted, amended by [0060](0060-what-a-build-costs-and-how-long-it-is-kept.md)

## Date

2026-12-26

## Context

ADR 0026 remembers an approval as a pair of images, and the results of a later build are compared
with the pairs. Three things went wrong around that:

- **The order of review and results mattered.** An approval given on build 11 after build 12 had its
  results never reached build 12. The reviewer approved the same change again, and its check stayed
  pending until then.
- **A lost commit status stayed lost.** The review commits first and GitHub is told afterwards. When
  GitHub could not be reached, the build was accepted and the pull request still said "awaiting
  review". Approving again did not help, since a repeated decision was not sent again.
- **A decision could be reversed but not taken back.** After a mistaken approve the only way out was
  to deny, which fails the check of a change nobody has looked at. And a batch ("Approve 3") silently
  replaced what somebody else had decided since the page was loaded.

## Decision

### A review is passed on to later builds

A committed review is applied to the later builds of the project that have results and show the same
change of the same story, whatever their branch, so that they look as if they had come after it:

- An **approval** reaches snapshots that are still pending. They are stored as approved with no
  reviewer, as an approval carried forward by the results is. A denied one stays denied.
- An approval that is **withdrawn**, by denying or undoing, is taken from the snapshots that have it
  only from an earlier build, including a capture that passed because it looked like the approved
  image (ADR 0056). They are pending again. What somebody approved there stays, and so does what another
  approval covers.

Each later build is changed by the same guarded commit as a review, and its check is sent. This is
best effort: the review itself is stored, so a later build that cannot be changed is logged
(`review_not_passed_on`). GitHub is told only after all of them are changed: it
may answer slowly, and somebody who takes the approval back meanwhile must find what it reached.

One request changes ten later builds, since each costs several queries and calls to GitHub, of which a
Worker on the free plan may make 50. The newest build of each line comes first, as its check is the one
somebody waits for: a busy pull request with twenty pushes must not keep the review from the others. The
review is **owed** to the rest, and to a build that could not be changed. Nothing is stored for that but
the due check (below): whoever sends the check of a build first brings its reviews up to date with the
approvals (`owed-reviews.ts`), leaving what somebody decided in the build itself.

A review is not passed back to earlier builds. The page of such a build names the newer one
(`newerBuild`): the newest build with results of the same line, platform and target, of a commit that
was not built before it. Running CI again on an old commit outdates nothing.

For this, and for the comments below, the builds a branch had before its pull request are of the line of
that pull request (`ports/newer-on-line.ts`): some CI services build every push. Builds of the default branch are not, as a
pull request from a branch of that name is a fork's. A baseline is still looked for on one line only (ADR 0056).

### Undo

`undo` is a third decision beside `approve` and `deny`. It makes the story pending, with no reviewer,
and withdraws the approval if the story was approved. Undoing a denial leaves the approvals alone:
one of the same change was given by somebody since.

### An approval the default branch has moved on from stays

Once a later build of the default branch was compared with the approved image, that image is the
baseline, whatever becomes of the approval. Undoing or denying it on the pull request would look as if
it worked and change nothing. So it is refused (`conflict`) and the answer names the build
(`take-back.ts`). It is still possible as long as the newest baseline of the default branch has the
image only by that approval: then it is taken back there too.

A pull request without a baseline on the default branch is compared with its own builds (ADR 0056), so the
same holds there: an approval is not taken back once the newest build was compared with the approved
image. The story is unchanged in that build, which has no button to decide it. An approval given on the
branch before it had the pull request is not taken back either once the pull request has such a build.

### A batch may leave other decisions alone

`POST /api/builds/:id/review` takes `onlyPending`. Snapshots another review has decided then keep that
decision and are counted in `skippedCount`, also when it commits while the batch does. The buttons
that say how many they decide send it. The buttons of one story do not: pressing the other one is
how a decision is reversed.

### The check is owed until GitHub has it

`builds.check_due_at` is set in the same write as the results or the review, when the project has an
installation. Only a sender that saw GitHub take the state it had read clears it, and only if it is
still the value read with that state, so a change made meanwhile stays due. A failed attempt sets it
to the time of the failure.

A check that is due is sent again:

- by the next decision on the build, also one that changes nothing;
- when the build is read (`GET /api/builds/:id`), once it has been due for 5 seconds, before which the
  request that changed it is probably still sending it;
- by the hourly job of [ADR 0060](0060-what-a-build-costs-and-how-long-it-is-kept.md) (`sendDueChecks`): the 20 that have been due the longest, of builds opened
  in the last 14 days.

The GitHub adapter also tries a status a second time by itself when GitHub answers 5xx or 429 or not
at all. `checkOutdated` in `GET /api/builds/:id` tells the page that GitHub is still behind;
the page then says so and reads the build again every 30 seconds.

### Comments

The reason of a denial is stored as a comment of kind `denial`, not on the snapshot, so it can be
answered and resolved. It stays when the denial is undone. Comments are plain text of at most 4000
characters in threads one level deep. The threads of a snapshot are listed with those carried over from
the last 100 builds before it of its branch or pull request: the ones on the same story that were open
when its build was made, so a remark is not lost with the next push. One that is resolved later stays
listed, as resolved, where it can be opened again. `GET /api/builds/:id/comments` counts the same threads
for every snapshot of a build at once.

A denial can be explained afterwards: denying again with a reason only adds it. When the denial is stored
and its reason is not, the page says so and keeps the text. A reply opens a resolved thread again, since
whoever wrote it had not seen that it was resolved, and the next build would not list what they said.

A lost answer must not store a comment twice, since none can be deleted. The web app reads the threads
before it calls a comment failed and before it sends the same text again. An id chosen by the browser
would make the API sure of it, for one more field in the contract and one more thing to check on the
server; it is left for when reading turns out not to be enough.

All of it is behind the `comments` flag, which is on by default since the review UI has pages for it.

## Consequences

- An open comment does not hold a check back; only a denial does. A comment cannot be deleted, points at
  a story and not at a spot of the image, and mentions nobody.
- Reviewing any build of a pull request is enough, whichever came first.
- With more than ten later builds, some show a review only when they are opened, or up to an hour later;
  with hundreds, up to a day, since the job sends 20 checks an hour.
- Undoing or denying on an old build can turn the green check of a newer one back to pending. That is
  what the reviewer asked for: the change is not approved any more.
- `GET /api/builds/:id` can call GitHub and write, but only for a build whose check is due.
- A check is sent at least once, not exactly once. A commit status can be repeated without harm.
- A build that completes while an approval is being withdrawn may still carry it forward. ADR 0056
  closes the other direction, an approval that commits while results are stored.
- On a host that does not run the hourly job, a status that failed twice waits for somebody to open or
  review the build.

## Alternatives considered

- **Read approvals when a build is read, and store no review for carried ones.** No passing on would
  be needed, but the tally, the build lists and the check of every build would depend on rows of
  others, which is what ADR 0013 avoids.
- **A queue for commit statuses.** It retries without anybody opening a page, but needs another
  binding, and a second implementation for self-hosted servers. A column does the same with any
  database.
- **Fail the review when GitHub cannot be told.** The decision would be lost with it, for a reason the
  reviewer cannot act on.
- **Restore the decision before the last one on undo.** It needs a history of decisions, and "nobody
  has decided" is what a mistaken click should lead to.
