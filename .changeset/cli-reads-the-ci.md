---
'@targus/cli': minor
---

`targus run` needs fewer flags in CI:

- The commit of a pull request is read from GitHub Actions, so `--sha` can go. A checkout that does
  not contain the commit is refused.
- Branch, pull request and commit are also read on GitLab CI, Bitrise, Buildkite and Codemagic, and
  the commit on EAS. The build links to the CI job, and records the CLI's version and the system the
  stories ran on.
- The default branch is the project's. `--base-branch` overrides it, and no longer defaults to
  `main`.
