# 0073. The packages are released together, by a maintainer, with Yarn

## Status

accepted

## Date

2026-12-26

## Context

`@targus/core`, `@targus/cli` and `@targus/react-native` are written to be published, and none of them is.
The CLI and the decorator speak to each other over Storybook's channel, and `targus init` installs the
decorator in its own version, so the two have to exist in the same version.

The manifests in the repository are not the published ones: `@targus/core` is `workspace:*`, and the exports
lead to `src/` under the `development` condition (ADR 0010). Yarn rewrites both when it packs; npm does
neither. A published version cannot be taken back, and the token of npm is worth more than any other
secret of the repository. Everybody with write access can start a workflow.

## Decision

- The three packages have one version (`fixed` in `.changeset/config.json`) and are released together.
- They are packed and published with Yarn only. `prepack` refuses any other packer
  (`scripts/check-packer.mjs`), then builds.
- `.github/workflows/release.yml` publishes them. It has `workflow_dispatch` as its only trigger. Its first
  job checks everything and packs the packages as npm would get them; the second, which publishes, runs
  only when an input says so. Both stop unless they run on the default branch and were started, or
  started again, by somebody with the Maintain or Admin role (`scripts/check-maintainer.sh`). The first
  stops when `scripts/release-ready.mjs` finds a changeset left.
- The npm token is a secret of the environment `npm`, whose reviewers approve the second job. No other job
  can read it, so a rehearsal needs no approval.
- The version is made in a pull request before (`yarn changeset version`), so what is published was reviewed
  and is on the default branch.

[docs/releasing.md](../releasing.md) has the steps.

## Consequences

### Positive

- Merging never publishes, and with reviewers on the environment nobody does it alone.
- A CLI and a decorator of the same version always fit.
- What npm gets can be rehearsed, on a laptop and in the workflow.

### Negative

- A release takes a pull request and two starts of a workflow.
- A change to one package gives the other two a new version as well.
- Who may start it is asked of GitHub's API in the workflow itself. Somebody who can change the
  workflow on the default branch can remove that; the environment's reviewers are what holds then.

## Alternatives considered

- **Changesets' own GitHub action**, which keeps a release pull request open and publishes when it is merged.
  Less work, but then a merge publishes, and the action needs write access to the repository all the time.
- **npm's trusted publishing**, without a token. Better than a token, and worth moving to. A package has to
  exist on npm before it can be set up.
- **A version for each package.** `init` would need a table of the versions that fit.
