# targus documentation

targus is visual review for a React Native app's on-device Storybook, and for web Storybooks: CI
screenshots every story in an iOS simulator, in an Android emulator (beta) or in headless Chromium, compares it with the
accepted one, and holds a GitHub check until each change is approved.

## Get started

- [What targus is](guide/overview.md): how it works, what you need, the words it uses.
- [Quickstart](guide/quickstart.md): from an app with Storybook to your first build, in three commands.
- [Set up with an AI agent](prompts/README.md): copy-paste prompts for Claude Code or Codex.

## Guides

- [Prepare your app](guide/prepare-your-app.md): install, the decorator, capture mode,
  deterministic stories, the simulator build.
- [Run targus in GitHub Actions](guide/ci-github-actions.md), or [in CircleCI](guide/ci-circleci.md).
- [Capture a web Storybook](guide/web.md): Chromium captures, Chromatic parameters, modes, and
  running native, web or both.
- [Capture on Android](guide/android.md) (beta): the app, the emulator, and what is not verified.
- [Publish your web Storybook](guide/published-storybook.md): open each story live beside its
  captures, with its controls.
- [Capture only what changed](guide/only-changed.md): leave out the stories a pull request cannot
  affect.
- [Play functions](guide/play-functions.md): capture a story after an interaction, on the web
  and on a device.
- [Several devices](guide/several-devices.md): an iPhone and an iPad in one run, each with its own
  check.
- [Review changes](guide/review.md): the review UI, and how baselines and approvals work.
- [Project settings](guide/project-settings.md): name, default branch, allowed differing pixels,
  tokens, deleting a project.
- [Notifications](guide/notifications.md): Slack, comments on pull requests, signed webhooks.
- [Troubleshooting](guide/troubleshooting.md): every error message and its fix.

## Reference

- [CLI](reference/cli.md): `targus init`, `doctor`, `capture`, `compare`, `run`, `skip` and `publish`, environment,
  exit codes.
- [Story parameters](reference/story-parameters.md): `parameters.targus.skip`, `delay` and
  `modes`.
- [Config file](reference/config-file.md): `targus.config.ts` or `.json`, the platforms a project
  captures.
- [API](../apps/api/README.md): the service's routes and configuration.

## Working on targus

For contributors: [AGENTS.md](../AGENTS.md) (where code goes, the rules),
[engineering standards](engineering-standards.md), the [design plan](plan.md), the
[web plan](web-plan.md), the [plan for closing the gaps with Chromatic](parity-plan.md) and the
[architecture decisions](adr/README.md).
