# Capture on Android (beta)

`targus run --platform android` captures an app's on-device Storybook in an Android emulator, and
reports it as a check of its own, `targus/android`. It works like the iOS capture: the same decorator,
the same story parameters, the same review.

> [!WARNING]
> **This is a beta that has not run on Android yet.** It was written from the documentation and the
> source of Android, and is tested against a simulated device only. Read
> [what is not verified](#what-is-not-verified), and do not make `targus/android` a required check yet.

You need:

- an app that is [prepared for targus](prepare-your-app.md), steps 1, 2 and 4;
- the Android SDK (Android Studio installs it) with its Platform-Tools and Build-Tools;
- a running **emulator with Android 13 (API 33) or later**, on a Mac or a Linux machine.

## 1. Open the channel

`isTargus()` reads how iOS launched the app, so **on Android it is always false**. Use a variable of the
build beside it. In `.rnstorybook/index.tsx`:

```tsx
const isCapture = isTargus() || process.env.EXPO_PUBLIC_TARGUS === 'true';

const StorybookUI = view.getStorybookUI({
  storage: { getItem: AsyncStorage.getItem, setItem: AsyncStorage.setItem },
  onDeviceUI: !isCapture,
  enableWebsockets: isCapture,
  shouldPersistSelection: !isCapture,
  host: 'localhost',
});
```

- `host: 'localhost'` is what iOS uses already. On Android, Storybook would call `10.0.2.2`, the emulator's
  name for your machine. That can work with one emulator on port 7007, but not from an app that
  targets API 37 or later without a permission. targus leads the emulator's `localhost` to the capture
  with `adb reverse`.
- Use the same `isCapture` wherever the app [freezes the clock or an animation](prepare-your-app.md#4-make-stories-deterministic).
- Expo puts `EXPO_PUBLIC_*` variables into the bundle by itself. In a bare app, add a Babel plugin that does,
  such as `babel-plugin-transform-inline-environment-variables`.

## 2. Allow the channel

A release build of an Android app may not open an unencrypted connection, and the channel is one
(`ws://localhost`). Allow it in the capture build only, so that the app you ship stays as it is.

**Expo.** Run `npx expo install expo-build-properties`, then in `app.config.js`:

```js
plugins: [
  // ...your other plugins,
  ...(process.env.EXPO_PUBLIC_TARGUS === 'true'
    ? [['expo-build-properties', { android: { usesCleartextTraffic: true } }]]
    : []),
],
```

It takes effect in `expo prebuild`. An `android/` folder that was made without the variable needs
`npx expo prebuild --platform android --clean` once.

**Bare React Native.** In `android/app/build.gradle`:

```gradle
if (System.getenv("EXPO_PUBLIC_TARGUS") == "true") {
  android.sourceSets.release.manifest.srcFile "src/targus/AndroidManifest.xml"
}
```

`android/app/src/targus/AndroidManifest.xml`:

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
          xmlns:tools="http://schemas.android.com/tools">
  <application android:usesCleartextTraffic="true" tools:replace="android:usesCleartextTraffic" />
</manifest>
```

An app with its own release manifest in `src/release` has to merge the two by hand.

**An app with a `networkSecurityConfig`** has to allow `localhost` there: Android ignores
`usesCleartextTraffic` then.

targus reads the manifest of the APK before the capture, and refuses one that cannot connect.

## 3. Build the APK

targus installs one `.apk`, a **release** build with the JavaScript in it. Save this as
`scripts/build-android.sh`:

```sh
#!/usr/bin/env bash
# Builds build/app-release.apk: a release APK with Storybook bundled in.
set -euo pipefail
cd "$(dirname "$0")/.."

export EXPO_PUBLIC_STORYBOOK_ENABLED=true
export EXPO_PUBLIC_TARGUS=true
# The emulator's processor: arm64-v8a on Apple silicon, x86_64 on Intel, AMD and most CI machines.
case "$(uname -m)" in arm64 | aarch64) ABI=arm64-v8a ;; *) ABI=x86_64 ;; esac

[ -d android ] || npx expo prebuild --platform android # Expo only
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures="$ABI")

mkdir -p build
cp android/app/build/outputs/apk/release/app-release.apk build/app-release.apk
echo "built build/app-release.apk"
```

The templates of Expo and React Native sign a release build with the debug key. If your app has a
release key instead, the build needs its keystore. Gradle builds again only what changed, so there is no
separate script for the JavaScript.

## 4. Capture

Start an emulator, from Android Studio or with `emulator -avd <name>`. Name the app in the
[config file](../reference/config-file.md#platformsandroid):

```ts
export default defineConfig({
  platforms: {
    ios: { app: 'build/Storybook.app', devices: ['iPhone 16'] },
    android: { app: 'build/app-release.apk' },
  },
});
```

```sh
npx targus doctor --platform android
npx targus capture --platform android --out visual/current --limit 3
```

`npx targus run` then captures both platforms and publishes a build for each. It checks both before it
captures anything, so somebody without a running emulator passes `--platform ios`. Without a config,
`npx targus run --app build/app-release.apk` captures Android, since the name ends in `.apk`.

### Which emulator

The only one that runs. When several do, name one with `device` in the config or `--device`: its AVD name
(`Pixel_7`) or its serial (`emulator-5554`). `ANDROID_SERIAL` counts too, after those two.

targus does not start emulators, and leaves yours running. It never picks a phone by itself, because a
capture changes system settings; one that you name may work, but is not supported.

Images depend on the emulator's screen, Android version and way to draw. Use the same ones for every
build that is to be compared, and take the baselines from CI, not from a laptop.

### Long screens

A story that is taller than the screen is captured whole, [as on
iOS](prepare-your-app.md#long-screens). For that the app has to fill the screen, also under the status
bar and the navigation bar (edge to edge). When it does not, a story keeps to the screen, and the run says
`content below the fold is not captured: the app does not fill the screen`.

### What a capture changes on the emulator

Before the first story: animations are off (React Native reports that as Reduce Motion), the status bar
shows 9:41 with full battery and signal, light mode and the default text size are set, the screen stays
upright and on, banners, crash dialogs and the keyboard on the screen are off, and the app runs in `en-US`.
The time zone of the emulator is UTC. The app gets all the permissions it asks for.

All of that is put back at the end, also after a failure or Ctrl-C. The app stays installed. When the CLI
is killed (`kill -9`), nothing is put back, and the next capture takes what it finds for your own settings.
To reset them by hand:

```sh
adb shell cmd uimode night no
adb shell settings put system font_scale 1.0
adb shell settings put system accelerometer_rotation 1
adb shell am broadcast -a com.android.systemui.demo -e command exit
for key in window_animation_scale transition_animation_scale animator_duration_scale; do
  adb shell settings put global "$key" 1
done
for key in hide_error_dialogs heads_up_notifications_enabled stay_on_while_plugged_in sysui_demo_allowed; do
  adb shell settings delete global "$key"
done
adb shell settings delete secure show_ime_with_hard_keyboard
adb shell cmd alarm set-timezone <your time zone, such as Europe/Paris>
adb shell cmd locale set-app-locales <the application id>
adb reverse --remove tcp:7007
```

Or start the emulator with `-wipe-data`, which deletes everything on it.

## What is different from iOS

- **Other appearances and text sizes take longer.** Android ends the screen of an app when the text size
  changes. targus therefore captures all stories in the default setting first, and launches the app again
  for each other setting that a story asks for.
- **A play function runs again** for each of those, on a new screen. On iOS it runs again for each text size.
- **Text sizes** are Android's font scales: `xs` 0.85, `s` 0.9, `m` 0.95, `l` 1, `xl` 1.15, `xxl` 1.3,
  `xxxl` 1.5, `ax1` 1.6, `ax2` 1.7, `ax3` 1.8, `ax4` 1.9, `ax5` 2. Android enlarges large text less than
  small text.
- **The app learns late that it is captured.** iOS says so at launch; on Android the CLI tells the
  decorator once Storybook has opened its first story, and has that one drawn again. From then on
  `withTargus` waits for remote images, draws a story anew for each mode, and reports native alerts, as on
  iOS. This needs a `@targus/react-native` as new as the CLI. An alert that Storybook's very first story
  opens by itself is open before that, and stays over the stories after it: give that story
  [`skip`](../reference/story-parameters.md), or let another one come first.
- **Spinners** are noticed only when two pictures of the story differ. Leave them out with `skip`.
- **`--only-changed` captures every story**, and says so.
- **One emulator for each run.** `--simulators` and a list of `devices` are for iOS.
- **A screen that forbids screenshots** (`FLAG_SECURE`) comes out black, and is reported as blank.

## The app never connects

```text
error: the app did not connect within 60s on port 7007: ...
```

1. **It was built without the variables.** Both of `scripts/build-android.sh` have to be set when Gradle
   runs, and the [channel](#1-open-the-channel) must not depend on `isTargus()` alone.
2. **It may not open the channel.** targus finds a missing `usesCleartextTraffic` by itself, but not a
   `networkSecurityConfig` that leaves out `localhost`; see [step 2](#2-allow-the-channel).
3. **It is a debug build**, which loads its JavaScript from Metro. Build a release APK.
4. **It opens on its own first screen**, not on Storybook; see
   [Open Storybook when the app starts](prepare-your-app.md#open-storybook-when-the-app-starts).
5. **The emulator is slow**, as on a CI machine without hardware acceleration: pass
   `--connect-timeout 120000`.

## Other errors

| Error | What to do |
| ----- | ---------- |
| `adb not found` | Install Android Studio or the SDK's Platform-Tools, or set `ANDROID_HOME`. |
| `no Android emulator is running` | Start one; the message lists the ones you have. |
| `... is offline` or `... is unauthorized` | Restart the emulator, or accept the debugging prompt on its screen. |
| `cannot read the application id of the APK` | Install the SDK's Build-Tools, or set `bundleId` in `platforms.android`. |
| `the APK has no code for this emulator` | Build with the `-PreactNativeArchitectures` that the message names. |
| `another build of the app is installed` | It was signed with another key, or is newer. Uninstall it with the command in the message, which also deletes the app's data on the emulator. |

Two runs on one emulator replace each other's app. Give each run an emulator of its own.

## In CI

> [!NOTE]
> Nobody has run this workflow yet. GitHub calls the nested virtualization that the emulator needs "not
> officially supported" on its runners.

A job for GitHub Actions, on Linux, beside the one of the
[iOS guide](ci-github-actions.md#1-add-the-workflow), whose triggers and environment it shares:

```yaml
  visual-android:
    runs-on: ubuntu-24.04
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - uses: gradle/actions/setup-gradle@v4
      - run: corepack enable
      - run: yarn install --immutable
      - run: bash scripts/build-android.sh

      - name: Let the emulator use hardware acceleration
        run: |
          echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules
          sudo udevadm control --reload-rules
          sudo udevadm trigger --name-match=kvm

      - name: Capture and publish
        uses: reactivecircus/android-emulator-runner@v2
        env:
          TARGUS_TOKEN: ${{ secrets.TARGUS_TOKEN }}
        with:
          api-level: 36
          target: google_apis
          arch: x86_64
          profile: pixel_7
          enable-hw-keyboard: true
          emulator-options: -no-window -gpu software -no-snapshot -noaudio -no-boot-anim
          # emulator-build: <the number in the log of your first good run>
          script: npx targus run --platform android --app build/app-release.apk --out visual/current --connect-timeout 120000
```

- **`emulator-build`.** The action installs the newest emulator on every run, and a new one can draw every
  story a little differently. Pin the number once a run is good.
- **iOS and Android are two jobs**, each with its own build and check. With both platforms in the config,
  `--platform` picks the one of the job; the iOS job needs `--platform ios`.

## What is not verified

Nobody has tried any of this on an emulator. If you do, please
[say what you found](https://github.com/maxcwolf/targus/issues).

1. The whole way: install, connect, capture, put everything back.
2. That two runs of the same app give the same images, and how long a story and a launch take.
3. That `adb shell` may change all these settings without root: the status bar, the time zone and the
   language of the app above all.
4. That the fixed status bar stays when dark mode is switched.
5. Where the gesture handle at the bottom is drawn. targus leaves that place out of the comparison, and
   computed it from the source of Android. Also whether the three navigation buttons always look the same.
6. That no "isn't responding" dialog of the system itself appears on a slow machine.
7. That targus reads the manifest of your APK correctly, and the Gradle lines for a bare app.
8. That targus finds what the app's icon starts (`cmd package query-activities`), and starts it. An app
   with several icons is started by the first one that Android names.
9. How a camera cutout shows, and whether the app draws around it when the status bar is hidden.
10. The CI job: disk space, the device profile and the name of the API 36 image.
11. Spinners and other native animations when animations are off, and that the keyboard stays away.
12. That the emulator finishes putting everything back when the CI job is cancelled meanwhile.
13. That `withTargus` notices the native alerts and share sheets of Android, and waits for its images. How
    the app is told that it is captured was tried on iOS only.
14. That stories taller than the screen are laid out, moved and joined as on iOS, whether the app fills the
    screen as targus measures it, and that the edges it leaves out of each screenshot hold all that Android
    draws there.

Left out for now: starting emulators, several of them in one run, phones, foldables, TV and Wear, and
Android before 13.
