# 0063. Notifications remember what each channel was last told

## Status

accepted. Adds the `notifications` table to the data model of [0050](0050-one-data-model-for-the-first-release.md)
and jobs to those of [0060](0060-what-a-build-costs-and-how-long-it-is-kept.md).

## Date

2026-12-26

## Context

Slack channels, servers of the user's and the pull request are to be told what became of a build.

- **The same news comes many times.** The CLI sends results again after a timeout; every push of a pull
  request brings a build with mostly the same changes; ten approvals in a row change one build ten times. A
  channel that says the same thing again and again gets muted.
- **Order is not given.** An older build can be reviewed after a newer one came in, and two requests can
  change a build at the same time.
- **One push makes several builds**, one for each device and platform (ADR 0056), which mostly show the same
  changes. To the people in a channel that is one piece of work.
- **Receivers are slow, away or wrong.** Nobody may wait for them, and no build or review may fail
  because of them. A Worker lives about 30 seconds after its answer and makes at most 50 requests on
  the free plan.
- **The address is typed by a user**, and our server calls it.

## Decision

### One row for each subject and channel

`notifications` has one row for each project, subject and channel. A subject is what the news is about: a
pull request or branch as one device captures it for one platform and target, or a comment. A channel is
a webhook's id, or `pr` for the comment on the pull request. The row holds the state the channel knows (`needs_review:<hash of the
changes>`, `approved`, …), the message, and when it is due. It is the memory, the queue and the guard against old news
in one:

- News of an older build, or of an older review version of the same build, changes nothing.
- The state the row already has sends nothing. A new state replaces the message, also one that is
  waiting for its next try: whoever was away gets only the newest.
- `passed` sends nothing and drops a message that waits, except an approval: the later build passes because
  of it, and the channel has only heard that a review is needed.
- The results of a build are its version 0, also when they are recorded again after a review. They must not
  hide a review that is stored and about to be recorded.
- A review that leaves changes undecided only updates the state (`settle`), so the next push with those
  same changes is silent.
- So does quarantining or releasing a story (ADR 0061): whoever does it is looking at the build. A message
  that waits to ask for a review of that story is dropped, and the comment is brought up to date.

What is news is decided in core (`notifications/build-news.ts`), from the snapshots alone.

### A channel follows the commit, a server each build

A generic webhook gets the news of every build. A Slack channel gets less (`services/slack-news.ts`):

- "Needs review" and "failed" only when the build has a story that waits or failed in no earlier build of
  the same commit and pull request. Four devices that show one changed button are one message; a story
  that only the tablet breaks is another.
- "Approved" only when no other build of the commit waits for a review or is denied. Every denial is sent.

What is not said is remembered like the rest, with no message. The other builds are read after the change was
stored, so of two reviews at once the later sees both; at worst both say "approved".

A run with `--filter` or `--limit` (`builds.partial`) is no news anywhere: somebody is trying something out,
and it says nothing about the stories it left out. Leaving out `unaffected` stories does not make a build
partial.

### Recorded in the request, sent after it

The row is written in the request that changed the build, before GitHub is told of the check, and sent when
the request has been answered: `ServiceDeps.deliverSoon`, and `AppDeps.defer`, which each host
supplies (`waitUntil` on the Worker). A delivery is claimed for a minute, so one that dies is taken over by the
next. Failures that may pass are tried again after 1 minute, 10 minutes, 1 hour and 3 hours by the job
`notifications`, every 5 minutes. A message is therefore sent at least once; its `webhook-id` stays the same.

Writing the row is best effort. It is not in the batch that stores the results or the review (ADR 0013): that
would tie three repositories together to save a message in the rare case that the Worker dies in between,
and the CLI's retry then records it anyway.

### The comment is written from the database

The comment on a pull request has no message of its own. When its row is due, the comment is rendered from the
builds as they are, and left alone if its text did not change. A row of it says what the check of the
commit says (ADR 0056): for each platform and target, the newest build of every device of the last commit,
taken together. It differs from the check in one thing: a partial build does not replace the whole one before
it. The comment carries a marker, so that it is found again when its id was lost. The App needs "Pull requests: read and write" for it. Whether it has that is
asked live for the settings page and stored nowhere.

### Addresses and secrets

- A webhook's URL is `https`, with a public name, on port 443, without credentials; a Slack one is on
  `hooks.slack.com/services/`. It is checked when it is stored and each time something is sent. No
  redirect is followed, and an answer is reduced to a code: its text could come from a private network.
- What a name resolves to cannot be checked in a Worker. Cloudflare refuses private addresses, and the
  flag `global_fetch_strictly_public` keeps our own zone out of reach too. Another host has to check
  the address when it connects (docs/hosting-portability.md).
- URLs and signing secrets are stored as they are, never answered by the API but for the one time a secret is
  made, shown masked, and never logged. Encrypting them with a key that is in the same Worker would
  protect them from little: only from a copy of the database without the Worker's secrets.
- Messages of a generic webhook are signed as Standard Webhooks describes.

## Consequences

- A project without webhooks and comments pays one indexed read for each build and review.
- A message can arrive twice, when the Worker dies between sending it and noting that.
- News of a review is lost if the Worker dies right after storing it. The next change is told.
- Rows nothing happened to for 90 days are deleted. The next news of that branch is then told as if it were the first.
- Two targets are captured minutes apart, so a channel can hear "needs review" of the first, and again of the
  second if that shows more. Waiting for all of them would need to know how many there will be.
- A new kind of news needs an event in `packages/core/src/notifications/event.ts`. Receivers rely on
  its fields, so they are added and never renamed.

## Alternatives considered

- **One Slack message for each build**, as for servers: four devices then make eight messages of one push and
  its approval.
- **One subject for the whole pull request**: a failure on one platform would hide the changes on another, and
  the guard against old news needs the number of one build.
- **Send in the request, remember nothing**: a push or a retry says everything again, and a slow receiver holds
  up the reviewer.
- **An outbox with a row for each message**: needs a second table for what was last told, and still has to
  drop messages that are out of date.
- **Cloudflare Queues**: another product to set up, not there on another host, and it knows nothing of
  repeats.
- **A Slack app with OAuth**: one click instead of a pasted URL, but it needs an app that is reviewed by Slack
  and a token for each workspace.
