# 0060. What a build costs, and how long it is kept

## Status

accepted. [0063](0063-what-each-channel-was-last-told.md) adds jobs and a schedule, and
[0068](0068-lists-show-thumbnails-the-cli-made.md) files that are kept with an image.

## Date

2026-12-26

## Context

The server stored everything it was sent, for ever, and answered for it with more work each time:

- **CPU.** The results of a build were written one bound parameter per cell. D1 takes 100 of them, so
  a build of 1,000 stories was 253 statements and about 50 ms of our JavaScript. Every approval
  the project ever gave was read as well. The Workers free plan allows 10 ms a request.
- **Bodies had no limit**, and neither had the strings and lists in them. A NUL character in the
  error text of a story made Postgres refuse the whole build.
- **A build whose run died** stayed `in_progress`, with no check on its commit: a pull request with
  the check required waited for something that would never come, and nothing said why.
- **Nothing was deleted.** D1's free plan holds 500 MB per database (10 GB on the paid plan), not the
  5 GB that ADR 0002 counted on; R2's holds 10 GB. Most of what fills them is the unchanged stories of builds nobody
  opens again. When D1 is full, no build can be stored.

## Decision

### Rows are written as JSON

The D1 repositories send many rows as one JSON parameter, which SQLite takes apart with `json_each`
(`repositories/json-rows.ts`). A build of 1,000 stories is four statements. The batch and its guards
are those of ADR 0013. An approval is read only for the stories that changed
(`ApprovalRepository.listFrom`).

### Requests have limits

A JSON body may have 64 KB, and those that carry a build's stories or the history of its commit 5 MB
(`middleware/json-body.ts`); more is a 413. A build has at most 8,000 stories, whose results fit in
that at about 600 bytes each. Text that people
read has its NUL characters and broken surrogates replaced, and what identifies something
is refused with them, as is an address with a NUL (`middleware/refuse-nul.ts`): Postgres takes neither. The CLI cuts an error text to the 4,000 characters the server takes,
and further when thousands of stories failed, so that all of them fit in the 5 MB. It measures the bytes
that are sent, since a Japanese character takes three and a line end in JSON takes two.

### A build without results for two hours has failed

- Every read shows it so at once: `failed`, with `abandonedAt`, and "The run did not finish". An
  hourly job stores it and sets the check, for builds that are less than a day old. The check is due from
  the same write on, so a run that dies in between does not leave it on "Capturing". A build
  without results cannot be reviewed: an empty one would count as passed.
- The check of a commit is "Capturing", pending, from when its build is opened, and as long as the
  newest build of any device has no results. This replaces "nothing until results arrive" of ADR
  0046.
- Results that come after all are taken, and the build is then like any other. A slow run is better
  shown late than refused.

### Old data is deleted unless something needs it

A daily job deletes what is older than `RETENTION_DAYS`: 90 by default, at least 7, 0 for never.

- **Builds** lose their `unchanged` and `skipped` snapshots and their story details, and get
  `prunedAt`. The build itself, its counts, and every story that changed in it stay, so a
  story's history has no holes. A pruned build is never a baseline.
- **Never pruned**: a build that is `accepted` or has something to review; the last 100 commits of the
  default branch that were built; the baseline of any build that is not old itself; and the newest
  build of a branch or pull request, on its platform and target, and the baseline there. The last does not
  hold for a line nobody has built for `RETENTION_DAYS`, if the default branch has a baseline that
  can take its place. Most of these are merged pull requests, and each would keep a row per story for ever.
  A commented snapshot stays.
- **Images** go when nothing has used them for that long, no snapshot shows them or was compared with
  them, and nobody approved them.
- **Storybooks** go, except the newest of the default branch, where one of a pull request does not count. Their files go when no Storybook and no
  build of the project names them and they were not sent within the last day.

Rows are deleted before bytes. A run that dies in between leaves bytes that nobody can name; the
other way round, the server would say it has an image that is gone, and the CLI would not
send it again.

A run deletes at most 10,000 snapshots, 2,000 images and 5,000 files. Deleting a row counts as writing one, and
D1's free plan stops every write after 100,000 a day.

For the same reason an image's `last_referenced_at` is written only when it is more than a day old. A
build of 1,000 stories writes about 3,000 rows (a snapshot and its two indexes), where touching every image wrote 2,000 more.

### Jobs run from Cron Triggers

`src/jobs.ts` runs the jobs and knows no platform; the Worker's `scheduled` handler calls it. Every hour
it also sends the checks that are due ([ADR 0059](0059-a-review-reaches-later-builds-and-its-check-is-owed.md)). Each job
writes one line to the log (ADR 0020), with `event: "job"`, what it did, and why it failed. One that
fails does not stop the next.

### Reviews of a pruned build

What changed in a pruned build can still be reviewed. Its tally then keeps the counts of the stories
that were deleted, which cannot be counted again.

## Consequences

### Positive

- 1,000 stories take about 9 ms of our JavaScript to store where they took 51, and 3,000 take 25 ms
  where they took 131, on the machine this was measured on. With 30,000 old approvals it is still
  9 ms, where it was 118.
- A pull request always says why its check waits.
- The storage of a project follows from how much it changes, not from how long it has been used.

### Negative

- **A build of 1,000 stories still needs more than the free plan's 10 ms**, with reading and checking
  the body, which takes 3 ms more. Smaller builds fit. The free plan tolerates some requests over
  it; a project that size should be on the paid plan.
- Accepted builds, builds left waiting for a review and the images of every changed story are kept for good.
  A project that accepts most of its builds frees little.
- A branch that is built again after 90 days is compared with the default branch, not with its own last
  build. Approvals are kept, so only what nobody approved is asked about.
- `images` has no index from a hash to its snapshots, as that would cost each build a write per story.
  The job reads every snapshot once a day instead, when there are unused images to look at: a million rows at
  most in a full free database, of the five million a day it may read.
- Two moments are not covered, each of milliseconds in a daily job: an image or a file that is
  deleted while another request sends the same bytes again can end up recorded without them.
- The files of a project are looked at only when it has just lost a build or a Storybook. What
  a failed run left waits until then. The bytes left by a run that died are never found again.
- On S3 each object is deleted with a request of its own, which needs a paid Workers plan or a container.
- The rows of a deleted project follow the same rules; nothing purges it as a whole.

## Alternatives considered

- **Delete old builds altogether.** Simpler, but links from pull requests and the numbers in a
  project's list would lead nowhere, and a story's history would forget who approved what.
- **An endpoint for the CLI to end a build it gives up on.** It helps only when the CLI can still send
  something, which a cancelled or killed job cannot. It can be added beside this.
- **Delete from the end of a request** (`waitUntil`), as sessions are. A project nobody uses would
  never be cleaned, and the work would come out of the request's CPU time.
- **Reference counts on images.** Exact and cheap to read, but every build would write a row per
  story to keep them.
