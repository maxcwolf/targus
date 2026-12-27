# 0066. A build is one of the default branch only when the CI event proves it

## Status

accepted

## Date

2026-12-26

## Context

The server takes a build that is on the default branch, and has no pull request, for one of that branch:
later builds are compared with it, and the first one is accepted without a review. The CLI may accept its
changes too (`--auto-accept-changes main`, [ADR 0058](0058-how-a-run-ends.md)). The CLI took the
branch from `GITHUB_REF`. On GitHub Actions that says where the workflow file comes from, not whose code the
job runs:

- A `workflow_run` job runs on the default branch, with its secrets, after any other workflow. It is
  the usual way to handle a pull request from a fork: the first workflow builds the app without
  secrets, the second one publishes. The CLI counted that as a build of `main`.
- `issue_comment` and others run on the default branch too, often to check out a pull request.
- On `pull_request_target` the ref is the base branch. The CLI read the pull request from the event
  file; without that file a fork's branch called `main` passed for ours.

So the code of a pull request nobody had looked at could become the baseline.

## Decision

A build counts as one of the default branch only when `--branch` says so, or when the event is
`push`, `schedule` or `workflow_dispatch` and names that branch.

On `workflow_run` the branch, the commit and the pull request are those of the run that it follows,
from the event file. That is the default branch when the run was started by one of the three
events above and its head repository is this one. The commit has to be in the checkout, as for
a pull request.

Everything else is code that may be someone else's. A build of it without a pull request number is on
a branch called `owner:branch`, with the owner of the fork, as GitHub itself writes it, or `event:branch`
where the event is all there is, such as `issue_comment:main`. No branch in git can have a colon in
its name, so the server never takes it for one of ours, whatever it does with branches. When that keeps a
build off the default branch, the run prints a warning that says so. A branch pattern of `--auto-accept-changes` does not match a branch that may be a fork's.
When the event file cannot be read and the job does not check out the commit by itself, the run stops and
asks for `--sha`.

## Consequences

### Positive

- No event that a stranger can cause gives a `main` build, whatever their branch is called.
- A `workflow_run` job reports on the commit of the pull request without a flag.

### Negative

- A job on `repository_dispatch`, `release` or another event that captures the default branch has to
  pass `--branch main`.
- GitHub does not name the pull request of a fork in `workflow_run`. The check still shows, since it
  is on the commit; the build has no pull request number unless `--pr` gives it.
- `--branch main` in such a workflow is believed, so it must not be copied from the event.

## Alternatives considered

- **Send the build as `trigger: pr` and leave its branch.** The server goes by the branch and the pull
  request number in every query that looks for a baseline, not by the trigger, and so do servers that
  are already deployed.
- **Refuse to run on `workflow_run`.** It is the way GitHub recommends for pull requests from forks.
- **Compare HEAD with `origin/main`.** Every branch that starts from the default branch may have the
  same tree as it, and a job may check the code out somewhere else.
