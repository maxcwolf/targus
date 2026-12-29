# 0070. `targus init` sets an app up, and `targus doctor` checks it

## Status

accepted

## Date

2026-12-26

## Context

A first build took five manual steps over three pages: a decorator, three Storybook options, a config
file and two scripts copied from the docs with a name to replace. Each has a mistake that shows only
after a native build of several minutes, as a timeout or a wrong picture. Chromatic's first build is
one command.

`@targus/react-native` has `isTargus()`, which knows at run time that targus launched the app, so
capture mode needs no build-time variable. A config names a simulator type, and targus creates the
simulator ([0069](0069-several-devices-share-one-run-and-one-port.md)).

## Decision

**`targus init` makes the changes.** It reads the app's files and git, prints everything it would do
with the changed lines, and writes only after a yes or `--yes`. All files are written or none: when one
cannot be written, the others are put back. A file that exists is never replaced. A few files of the
user's own are edited, the Storybook preview and entry and the configs of the two bundlers (for
[0064](0064-the-bundler-says-what-changed.md)), and only when the edit is certain: comments and strings
are blanked out, and the one list, call or export is found by its brackets. Anything else is left
alone, and init prints what to add by hand. There is no parser: the CLI would need one as a dependency.

**What was found is shown, and a guess is called one.** Init says what opens Storybook when the app
starts, and with which variable. An app in which nothing does, such as one with Storybook as a route,
gets the exact change to make: targus can only capture what the app opens on. The same goes for a
default branch that neither the clone nor origin names.

**The build scripts are the user's.** Init writes them into `scripts/`, where the app's team can read
and change them, rather than hiding a native build behind a targus command. They write the app where
the config has it, `build/Storybook.app` by default. A committed `ios/` folder is the team's work, and
`expo prebuild` deletes it, so the script runs that only when there is no such folder or git ignores
it. It decides when it runs, since a team can commit the folder later.

**The packages are installed at the CLI's own version**, and never by a CLI that was not published
(version `0.0.0`): their names could then belong to somebody else.

**`targus doctor` only looks.** Each check answers in seconds and gives one fix. Checks reuse the code
of init and of the capture: the same functions say whether the decorator and capture mode are there and
choose the simulators, the same server binds the port, the same browser launch runs. A problem makes it
exit 1. What it cannot tell is a warning, which does not, but then it does not say `Ready` either.

**A build that is older than the source is said so**, by doctor and, outside CI, by `targus run`, which
captures what was built and would otherwise show no change without a word. `targus run` says it before the
capture and again in its last lines, after a line for each story. In the same two places it says that files
are not committed: the build is the one of the last commit, whose check and baseline it can change. When all
is committed but the commit does not look pushed, it says that instead, since GitHub refuses a check on a commit
it does not have. All are warnings and never refuse, since none is certain to matter.

## Consequences

### Positive

- A first build is `init`, one build script and `run`.
- Doctor and init cannot disagree on what set up means.

### Negative

- An app that builds its preview or its entry in an unusual way still needs a hand.
- The scripts are copies: a later improvement does not reach an app that was set up before.
- Building again after a change stays a step of its own.
- `expo prebuild` runs on every native build of an app that does not commit `ios/`: a minute or so,
  for a build that has every native package in it.

## Alternatives considered

- **Edit with the TypeScript or Babel parser.** Exact, but a large dependency, or one looked for in the
  app's `node_modules` that may be missing.
- **Set capture mode with a build-time variable**, as the guide did before. It needs a Babel plugin in
  a bare app, and an app built without it shows the Storybook sidebar in every image. An app that does
  it this way keeps working.
- **Build the app inside `targus run`.** One command fewer, but native builds fail in many ways that are
  the app's own, and CI caches the build by itself.
- **Name an exact Xcode in the workflow.** GitHub removes versions from its images, and the job would
  then fail in a repository that changed nothing. What the images depend on is the iOS version, which
  follows the baseline.
