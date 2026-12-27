---
'@targus/cli': minor
'@targus/core': minor
'@targus/react-native': minor
---

Capture on Android, in beta: it has not been run on an emulator yet, and
`docs/guide/android.md` lists what is not verified. `platforms.android` in the config, or an `--app`
that ends in `.apk`, captures the on-device Storybook in a running emulator over `adb` and reports it as
`targus/android`. Appearances and text sizes each get a launch of the app of their own, and the
emulator is put back as it was. An APK that may not open the channel is refused before the capture, and
`targus doctor --platform android` checks the setup. The CLI tells an app that does not know it that it is
captured, so `withTargus` waits for images and draws modes anew on Android too. `isTargus()` is documented as always false on
Android: test a variable of the build there. Core gains `gestureHandleRegions`.
