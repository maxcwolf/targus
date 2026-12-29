---
'@targus/core': minor
'@targus/cli': minor
'@targus/react-native': minor
---

`targus run --only-changed` captures only the stories a change can affect (ADR 0064). It compares what
was bundled into the app or the web Storybook with the baseline's, so it needs no git history. The
other stories keep their image, and when there is nothing to capture, no simulator is started. Without
something to compare with, the run captures everything and says why.

- Set it up with `withTargusMetro` from `@targus/react-native/metro` in `metro.config.js`, and with
  `addons: ['@targus/cli']` in `.storybook/main` for a web Storybook built with Vite.
- Turn it on with `--only-changed` or `onlyChanged: true` in the config file. The default branch still
  captures everything, unless the value is `always`. `--no-only-changed` turns it off for a run.
- `--json` says what differed from the baseline, as `onlyChanged` of each build.

Core: `SourceModules`, `compareModules`, `carriesOver`, `FindBaselineRequest`, `FindBaselineResponse`,
`CreateBuildRequest.baselineBuildId`, and `importPath` of `StoryIndexEntry`.
