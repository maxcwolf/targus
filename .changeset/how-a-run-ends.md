---
'@targus/core': minor
'@targus/cli': minor
---

`targus run` says what came of the build and what to do next, and ends with an exit code to rely on
(ADR 0058):

- It exits 1 when a story failed to render, though the build is published. `--exit-zero` ignores
  that, and `--exit-code-on-changes` also exits 1 while a change is not approved.
- `--auto-accept-changes [branch]` approves what changed without a review.
- `--json <file>` and `--junit-report <file>` write what came of the run.
- `--filter` and `--limit` publish a partial build: the stories left out keep their baseline.
- The last lines name the check and its commit in place of the check run id: `check: targus/ios on
9b1c2de`. The `build: <id>` line stays as it was.
- It warns when the build is not compared with the commit the branch starts from.

`targus skip` is new: it lets the check of a commit pass without a capture.
