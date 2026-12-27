# 0062. A device capture holds the simulator still, varies it, and puts it back

## Status

accepted, amended by [0065](0065-a-capture-proves-what-it-shows.md) and
[0071](0071-a-tall-story-is-laid-out-on-a-taller-surface.md): a story that is
taller than the screen is stable when two joined images of it agree, not three.

## Amended by

The CLI waits until the app says that the story has been drawn in the new appearance or text size. A dialog
that appears in an app that has shown other stories is not taken for the story's own. A setting that
cannot be read stops the capture before it is changed.

## Date

2026-12-26

## Context

A review of real captures (2026-12-26, a probe app with 27 awkward stories on iOS 18.3 and 26.0)
found that two runs of the same app gave different images, and that a run left traces:

- The Dynamic Island is drawn into a screenshot at random, and the corners with it.
- A native alert, action sheet or share sheet stayed on screen over every later story.
- An `Image` with a remote source was captured before it had loaded.
- A spinner passed for a still story when two screenshots met it at the same angle.
- The caret of a focused input blinked, and dates followed the language and time zone of the Mac.
- `parameters.targus.modes` was ignored, and dark mode needed a second run.
- Ctrl-C, or a failure, left the simulator in dark mode, at the largest text size, or with a
  status bar of 9:41.

What was tried on both runtimes:

- `simctl io screenshot --mask=black` draws the island and the corners black, always.
- `ReduceMotionEnabled` and `PrefersNonBlinkingCursorIndicator` in `com.apple.Accessibility`, set
  before the app launches, make `isReduceMotionEnabled()` true and the caret steady. Twelve of
  twelve screenshots were identical; without the second, four differed. A spinner still turns.
- The environment of a launched app sets its time zone (`SIMCTL_CHILD_TZ`), and its arguments the
  language and region.
- Nothing `simctl` offers closes a native dialog. Ending the app does.
- Storybook's `updateGlobals` renders the story on screen again, without its play function.
  `forceRemount` runs that. A global the project does not declare is dropped without an error.

## Decision

**A steady simulator.** Before the launch the CLI turns on Reduce Motion and the caret that does
not blink, and marks the keyboard's introduction as seen. The app runs in `en-US` and UTC.
Screenshots use `--mask=black`. On a device a story is stable when **three** screenshots agree, the
third after one and a half times the gap, and the app says that nothing animates: `withTargus`
looks for an `ActivityIndicator` or a refreshing `RefreshControl` in React's tree when the CLI
asks (`targus/isAnimating`). A story that says so, but looks the same in every attempt, has its
spinner out of sight and is stable. A screenshot that fails is taken again, within the story's
attempts.

**Images.** During a capture `withTargus` reports a story only when the remote sources of its
React Native images have loaded or failed, for 5 s at most. It says that it is there
(`targus/ready`) with the first story it draws, so that the CLI waits for that report from the start,
and asks nothing of an app with an older `withTargus`.

**Native dialogs.** `withTargus` notices calls to the native modules behind `Alert`,
`ActionSheetIOS` and `Share` and tells the CLI (`targus/nativeDialog`). The story is captured with
its dialog; before the next selection the CLI launches the app again. This is the one disconnect
that ADR 0021 does not count as a crash. After a launch Storybook opens a story by itself, the first
one or the last one shown, and that may be the very story with the dialog. So `withTargus` holds a
dialog back until the CLI has selected a story: it opens for that story and is dropped for another.

**Variants.** A story is captured in each of its modes, in each appearance, at each text size. The
variant's name joins the parts that are not the default in that order with `-`: `dark`, `ax5`,
`compact-dark-ax5`. `platforms.ios.appearances` and `platforms.ios.contentSizes` are the lists of
a story that sets none; a story's own list, an empty one too, replaces the project's.

**Modes on a device** are globals only. The CLI sends them with `updateGlobals`, checks that the
app took them, waits until the story has been drawn anew (`withTargus` mounts it again) and runs
its play function again. Globals go back to the project's before the next story. A `viewport` is
ignored, and modes that differ only in it are captured once. `parameters.chromatic.modes`,
`viewports` and `ignoreSelectors` stay the web's: they name what the web Storybook declares.

**A story that fails** is not captured in its other variants. The server records the ones its
baseline has as `skipped`, with that error, so that they keep their baselines; `removed` would lose
them. They do not hold the check back themselves: the failed variant does, unless it is quarantined
([ADR 0061](0061-a-quarantined-story-does-not-hold-the-check-back.md)).

**Putting it back.** `SimctlSettings` reads each setting before it first changes it. `restore()` on
the `DeviceDriver` puts them back, after success, failure, SIGINT and SIGTERM alike, and ends the
app. After a signal the CLI does this for 5 s at most and exits with 130 or 143; a second signal
ends it at once. Two things are not put back: the notice services of ADR 0033 stay off, and a
status bar override that someone had set is cleared, since `simctl` cannot say how it was set.

## Consequences

### Positive

- Two runs of the demo app (93 stories, 112 snapshots) had no changed story, on iOS 18.3 and on
  26.0: 106 were unchanged and six, its spinners, `unstable` both times. On 18.3 the 106 files were
  the same byte for byte.
- Light, dark and large text are reviewed in one build, and a Mac used for a capture is as it was.
- A dialog spoils no other story.

### Negative

- Every iOS baseline changes once, where the island and the corners are.
- The third screenshot adds about half a second to each still story: 0.27 s for the call and a gap
  of 0.23 s, close to a minute for 112 snapshots.
- A story with a native dialog costs a launch of the app, which has to load every story again.
- `withTargus` reads React's tree and React Native's module registry, which are not public. What it
  cannot read it treats as absent: no wait, no spinner, no dialog.
- An image view from another library, or a background image, is not waited for.
- With Reduce Motion on, a component that respects it is not captured in its animated form.
- New required methods on `DeviceDriver`: `reduceMotion` and `restore`.
- `SIGKILL` and a crash of the CLI leave the simulator as it is. The next run pins what it needs, but
  takes what it finds for the state to restore.

## Alternatives considered

- **Freeze animations inside the app.** There is no one clock to stop: Reanimated, `Animated` with
  the native driver and UIKit each have their own.
- **Tap a dialog's button.** It needs another tool on the runner, and may run the button's action.
- **A new app launch for each mode or appearance.** Slower, and a running app follows both.
- **Read `parameters.chromatic.modes` on a device too.** Most name a viewport or a global of the web
  Storybook, and would be errors in the app.
- **Take a third screenshot only when a spinner is known.** An animation of the app's own would
  still pass by chance.
