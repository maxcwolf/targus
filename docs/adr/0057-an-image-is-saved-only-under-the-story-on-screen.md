# 0057. An image is saved only under the story that is on screen

## Status

accepted, amended by [0065](0065-a-capture-proves-what-it-shows.md)

## Amended by

A story that hangs the app no longer ends the capture: it is recorded as an error, and the app is started
again.

## Date

2026-12-26

## Context

ADR 0022 let a selection go on 1 s after `storyRendered` when the decorator had not reported, for
apps that do not run it. A review of real captures on a simulator (2026-12-26) found that this
saved images under the wrong story, stable and without an error, in two common cases:

- **A slow story.** Storybook RN sends `storyRendered` before React renders. A story that blocks
  JavaScript for more than 1 s was photographed while the story before it was still on screen.
- **`--filter`.** The app answers `RN_GET_INDEX` before it has opened its own first story. A story
  selected in between was replaced by that one. Three of six identical runs saved the first story
  under the filtered story's name.

The same grace hid a decorator that throws outside `withTargus` (Storybook's red box was the
image) and a story that hangs the app. Other events went unread: an error thrown after the first
commit, what a loader or `beforeEach` threw, and whose play function had failed.

What Storybook RN 10.7 and Storybook 10.6 send, read in their source and seen on a simulator:

- `storySpecified` once, when the app opens its first story, after it has loaded every story file.
- `currentStoryWasSet` at every switch, whoever asked for it.
- `storyPrepared` with the story's parameters, before it renders; not with `storyUnchanged`.
- `storyThrewException` or `storyErrored` with no story id, then `storyRenderPhaseChanged` to
  `errored` with it. For a play function the order is the reverse, and a play function runs to
  its end after another story was selected.
- `{ type: 'pong' }` for every `{ type: 'ping' }`, sent from JavaScript.

## Decision

We will treat a story as on screen only when the app has shown it to be, and ask again after the
screenshot. `StoryTracker` in the CLI keeps what the app says; `WsStorybookChannel` waits on it.

- **Start-up.** `getIndex` resolves only after the app has opened its first story by itself,
  within `--connect-timeout`. An app that never does fails the run.
- **With the decorator.** Once any `targus/` event was seen, a selection is answered only by the
  story's own report. Without one it fails at `--render-timeout`, and the message says to put
  `withTargus` last in `decorators`, which Storybook makes the outermost.
- **Without the decorator.** The grace of ADR 0022 stays for the first story. After it, and for
  every later story, the CLI pings the app: the answer comes from JavaScript, so React has had its
  turn. A capture that never saw the decorator ends with a warning.
- **After each screenshot** the capture asks the channel what the app shows (`shownStory`). An
  error makes the result an error, for a content size too. Another story means the image is
  thrown away and the story selected again, three times at most, then an error.
- **Parameters** come from `storyPrepared`, so `skip` wins over anything the story throws, and
  `parameters.chromatic` is the fallback on a device as on the web (ADR 0037). The decorator's
  reports carry both for the same reason.
- **Errors** are given to the story the `errored` phase names, not to the one being waited for.
- **A hang.** When a selection has timed out the CLI pings the app at once. One that does not answer
  within 10 s hangs, which ends the attempt and names the story that was selected when the app fell silent
  ([ADR 0065](0065-a-capture-proves-what-it-shows.md) says what comes next). A story that blocks JavaScript
  for less than 20 s (the default `--render-timeout` and those 10 s) therefore fails alone. The app is asked
  about the story that timed out, and not after a number of silent heartbeats: by then the next story has
  timed out in the same app, and it did nothing wrong. An app that answers costs no wait.
- **Who may connect.** The channel listens on `127.0.0.1` and `::1` only, unless `--host` names
  an address, and refuses a browser page of another site: the origin has to be local or, with
  `--host`, the address the client connected to, which is what React Native sends. The first app that connects is the app;
  a second one is ignored, with a warning, until the first has gone.
- **`isTargus()`** in `@targus/react-native` tells an app that a capture launched it. The CLI
  launches with `-targus 1`, which iOS hands to the app as a setting of that process.

## Consequences

### Positive

- An image of another story cannot be approved as a story's baseline unnoticed.
- `skip` works for a story that cannot render on a device, which is the main reason to use it.
- Errors arrive when they happen, with their own message, instead of as a timeout.
- `isTargus()` is right at the top of `preview.tsx` and inside a package, where Expo does not
  inline `EXPO_PUBLIC_*` variables in a release bundle.

### Negative

- A story that `withTargus` does not wrap is an error in an app whose other stories it wraps.
- With `withTargus` outermost, a provider that renders nothing while it loads counts as mounted.
  Such a provider belongs after `withTargus` in `decorators`, or needs a `delay`.
- A capture starts only when the app has loaded all its stories, which it had to do anyway.
- The CLI depends on more of Storybook's events, whose order was found by reading and experiment.
- `isTargus()` reads the globals behind React Native's module registry, since this package does
  not import `react-native`. If a release renames them it answers false.

## Alternatives considered

- **A longer grace.** It moves the limit and slows every story of an app without the decorator.
- **Read the story id off the screen** (Storybook sets it as an accessibility label). It needs
  another tool on the runner, and slows every story.
- **Relaunch the app after a hang and go on.** More of the capture survives, but a relaunch takes
  as long as many stories, and the hanging story has to be fixed or skipped all the same.
- **Close the second client.** An app that reloads may connect again before its old socket has
  closed, and Storybook does not retry.
- **`isTargus()` from `EXPO_PUBLIC_TARGUS`.** Not inlined under `node_modules` in a release
  bundle, and true in a capture build that a person opens.
