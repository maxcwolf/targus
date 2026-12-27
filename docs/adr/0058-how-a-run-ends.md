# 0058. How a run ends, and which commit it is for

## Status

accepted, amended by [0061](0061-a-quarantined-story-does-not-hold-the-check-back.md) and
[0066](0066-a-main-build-needs-proof.md)

## Amended by

`--auto-accept-changes` leaves the change of a quarantined story undecided (ADR 0061).

Which job counts as one of the default branch is decided by the event, not by the ref of the job. A run
that published nothing writes its reports too, with the reason.

## Date

2026-12-26

## Context

`targus run` ended with 0 whatever was in the build, and printed the check's id. A review of the CLI
(2026-12-26) found that people could not tell from the job what had happened, and that a run could
say something about the wrong commit or the wrong set of stories:

- A story that threw left the job green. Without the GitHub App nothing else showed it.
- `--filter` published a build in which every other story was missing, or removed.
- On a GitHub Actions `pull_request` event the check went to the merge commit that
  `actions/checkout` makes, where nobody sees it, unless `--sha` was passed.
- `--base-branch` defaulted to `main`, so a project whose default branch is `develop` never had a
  `main` build, without a word.
- A repository that requires the check cannot leave targus out for a change to its docs: the check
  would stay pending for ever.

## Decision

**Exit codes.** 0 when the build is published, with or without changes: the check gates the merge.
1 when the run failed or a story failed to render. `--exit-code-on-changes` gives 1 while a change is
not approved, for projects without the check. `--exit-zero` gives 0 once the build is published. The
reason for a 1 is printed. A story that failed has no code of its own: a script that needs to tell
the two apart reads `--json`.

**Accepting without a review.** `--auto-accept-changes [branch]` sends `autoAccept` with the results.
The server approves what changed or is new, signed `targus`, right after it stored them, by the rules
of any review, so it needs no second definition of "approved". It never confirms a mass removal
(ADR 0056): a run that lost half its stories is broken more often than it is right. A pattern that
names the default branch does not match a pull request from a branch of the same name, which a fork
can have.

**Skipping.** `targus skip` calls `POST /api/builds/skip`, which sets the check of a commit to
success. No build is stored, so nothing becomes a baseline. A commit that has a build with results
keeps the check of that build, or the token could turn a denied change green.

**Partial builds.** A story that `--filter` or `--limit` left out is sent as `skipped` with the reason
`filter`, and keeps its baseline (ADR 0056). The run says that the build is partial, and so does the
check, which would otherwise pass without a word about the stories nobody looked at.

**The commit.** In order: `--sha`; on a pull request, the commit the CI service says was pushed; what
is checked out. When it is not what is checked out, the checkout has to contain it, or the run stops:
on `pull_request_target` GitHub Actions names the pull request and checks out the base branch, and
the check would pass on stories that are not the pull request's. The merge base is still that of
what is checked out. The branch, the pull request and the job's address come from the variables of
one service (`run/ci-jobs.ts`), never mixed from two.

**The default branch** is the project's, which the API answers with the token check. `--base-branch`
overrides it.

**The baseline is named.** `POST /api/builds` answers the number and commit of the baseline build. The
run warns when that is not the commit the branch starts from, since the review then shows changes the
pull request did not make.

**The token stays on https.** An `http://` address is refused unless it is this machine or
`TARGUS_ALLOW_HTTP=1` is set, and a redirect is an error, not followed.

## Consequences

- A job with a story that throws is now red. Add `--exit-zero` to keep it green.
- Anyone who holds a project token can accept that project's changes, or pass the check of a commit
  that has no build. Whoever holds it could already publish any images, a build without a change
  among them, so this adds no power, but it is one more reason to keep the token in a CI secret.
- Accepting is a second write after the results. If the server stops in between, the CLI sends the
  results again, and the replay (ADR 0031) accepts what still waits.
- A build that is still being captured does not stop a skip of the same commit. Its results replace
  the check when they arrive.
- GitLab's merge request number is not sent, because it is not a pull request on GitHub. EAS names
  only the commit, so it needs `--branch` and `--pr`.
