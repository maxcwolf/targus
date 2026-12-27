---
'@targus/cli': minor
---

`targus run` when something goes wrong, and which build is the default branch's (ADR 0066):

- On GitHub Actions a job on `workflow_run`, `issue_comment` and the like is no longer counted as a
  build of the default branch, so the code of a pull request cannot become the baseline unseen.
  On `workflow_run` the branch, the commit and the pull request come from the run it follows. If you
  capture the default branch on another event than `push`, `schedule` or `workflow_dispatch`, pass
  `--branch`.
- `--json` and `--junit-report` are written, with the error, when nothing was published.
- A capture that could not be published is kept, and the run prints how to publish it. Temporary captures
  are removed otherwise.
- `--from-capture` uses the `target` and `deviceName` of the config. `--filter` and `--limit` are refused
  with it.
- `--storybook` without a config means `--platform web`. A flag for a platform that is not captured is an
  error, and so is a `--udid` that does not exist, also with `--device-name`.
- Images are uploaded and downloaded six at a time, and a long upload says how far it is.
- Ctrl-C closes the browser and the server of a web capture, and publishes no Storybook any more.
- `--storybook https://.../?path=/story/a` works, and an address that is no Storybook says so.
