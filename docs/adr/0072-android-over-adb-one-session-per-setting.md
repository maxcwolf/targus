# 0072. Android is captured over adb, one app session per system setting

## Status

accepted

## Date

2026-12-26

## Context

Builds have belonged to a platform since [0036](0036-builds-belong-to-a-platform.md), so the server and
the web app take Android builds. Nothing could make one: the CLI only drove iOS simulators.

Two things differ from iOS:

- **A change of the text size ends the screen of a running app.** `fontScale` is not among the
  `configChanges` of the templates of Expo and React Native, so Android destroys the activity and makes
  a new one. Storybook starts again with its first story. The way iOS does it, changing the setting
  under the running app and photographing it once it holds still, could then save the first story, or
  the screen of before, under the name of another one, without an error. `uiMode` (dark mode) is in both
  templates, but an app may have taken it out.
- **Commands fail without saying so.** Many commands of `adb shell` print an error and exit with 0, and
  a setting stays when the CLI is killed.

This was written without an Android device: from the documentation, the source of Android and the
installed versions of React Native and Storybook, with tests against a fake device.

## Decision

**The CLI drives an emulator over `adb`**, behind the `DeviceDriver` port and Storybook's channel, as on
iOS. The app and the setup stay almost the same, nothing of targus's is installed on the device, and it
runs on Linux. The user or CI starts the emulator. targus finds it, and never picks a phone by itself,
because a capture changes system settings.

**Each system setting has an app session of its own.** The first session captures every story in the
default setting. Then, for each other combination of appearance and text size, the app is stopped, the
setting changed, and the app launched again for the stories that ask for it. Modes, which are Storybook
globals, stay inside a session. What differs between the platforms is one record,
`NativePlatform`, with `settingChanges: 'live' | 'relaunch'`; there is one capture path.

**Each setting is read back.** When the text size or the appearance did not take, the capture ends: its
pictures would have the wrong names. Any other setting is a warning.

**Everything is put back by one script**, on success, failure and Ctrl-C. It is sent to the device in one
command, so that a CI job that is being cancelled has time for it. The device ends a shell whose `adb` is
gone (`SIGHUP`, and closed pipes), so the script ignores that and finishes.

**The CLI tells the app that it is captured.** Android hands an app no launch argument, and without a
native module nothing else that JavaScript can read at once says how the app was launched, so
`isTargus()` is always false there. When an app has reported its first story and has not said
`targus/ready`, the CLI sends `targus/capture` over Storybook's channel. `withTargus` then does all that
it does on iOS ([0062](0062-a-device-capture-holds-the-simulator-still.md)), which modes need most: a
component that reads a global once would keep the look of the mode before, under the name of the next.
The CLI has the first story drawn again, as it does for a mode, since it was drawn before. An older
`withTargus` does not answer, and nothing waits for it.

**The channel stays on this machine.** `adb reverse` leads from the emulator's `localhost` to the
channel, so nothing listens on the network. Such connections come from `adb` or from the emulator, not
from an app that can be told apart, so a capture on Android takes connections from any program of this
machine, and none from an iOS simulator. The origin `http://10.0.2.2`, Storybook's own default on Android,
is accepted too.

**An APK that cannot connect is refused before the capture.** Release builds may not open an unencrypted
connection unless the manifest says so, and nothing that the device logs tells why the app stays silent.

**It is a beta, and says so**: in `--help`, before each capture, in the docs and beside the platform in
the web app. The guide lists [what is not verified](../guide/android.md#what-is-not-verified). It is no
feature flag ([0048](0048-feature-flags.md)): the feature is complete, it is not proven. The beta ends when
that list has been checked on an emulator, and in CI.

## Consequences

### Positive

- Android and iOS have the same config, flags, story parameters and review.
- A capture without other appearances or sizes launches the app once.

### Negative

- Each further setting costs a launch, and a play function runs again in each session.
- `isTargus()` is false on Android, so an app needs a variable of the build to open the channel and to
  freeze its clock.
- What the first story does before the app knows of the capture cannot be undone: a native alert that it
  opens by itself stays over later stories. Spinners are found only by comparing pictures.
- `--only-changed` captures every story on Android.
- One device for each run. Starting emulators, and several at once, are left for after the beta.

## Alternatives considered

- **Change the setting under the running app, and wait for Storybook to come back.** Faster, but nothing
  tells the old screen from the new one, and the mistake is a wrong picture without an error.
- **A test APK that photographs the app from inside the device.** A second signed APK and a Gradle setup
  in every app.
- **The app photographs itself.** It misses dialogs and other windows: wrong pictures that look right.
- **The emulator's gRPC interface.** Partly unstable, and the emulator has to be started with extra flags.
