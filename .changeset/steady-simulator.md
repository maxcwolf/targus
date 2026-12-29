---
'@targus/core': minor
'@targus/cli': minor
'@targus/react-native': minor
---

A capture on the iOS simulator holds still, covers more, and leaves nothing behind (ADR 0062).
**Every iOS story changes once**: the screenshots now draw the Dynamic Island and the corners black.
Approve that one build.

- `parameters.targus.appearances`, and `platforms.ios.appearances` and `contentSizes` in
  `targus.config`, capture stories in light and dark mode and at other text sizes in one run.
- `parameters.targus.modes` works on a device: its globals are applied to the running app and put
  back before the next story. `parameters.chromatic.modes`, `viewports` and `ignoreSelectors` count
  on the web only.
- Reduce Motion is on, carets do not blink, and the app runs in `en-US` and UTC. A story is still
  when three screenshots agree, and one with a spinner is always `unstable`.
- With `withTargus`, a story waits for its remote React Native images, and a native alert or sheet no
  longer covers the stories after it.
- A failed screenshot is taken again. A capture that fails or is stopped leaves no temporary directory
  behind.
- Appearance, text size, motion and status bar are put back after a capture, after a failure and
  after Ctrl-C, which ends with exit code 130.
- `DeviceDriver` gains the required methods `reduceMotion` and `restore`; `StorybookChannel` gains the
  optional `isAnimating`, `dialogOpened` and `relaunch`.
