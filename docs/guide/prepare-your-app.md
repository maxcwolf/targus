# Prepare your app

targus captures the app you already have, booted into its on-device Storybook. Four changes make
it capturable, and one build script turns it into a simulator app the CLI can install. This page
explains each one. [`targus init`](quickstart.md#1-set-the-app-up) makes all of them for you, and
the [setup prompt](../prompts/setup-app.md) has an AI agent do it. Read on to do it by hand, or to
know why something is there.

You need an app where on-device Storybook already works in the iOS simulator
(`@storybook/react-native` 10 or later), usually switched on with an environment variable such
as `EXPO_PUBLIC_STORYBOOK_ENABLED=true`. An app that is only a Storybook needs no such switch.

> [!NOTE]
> **In a monorepo**, "your app" on this page is the React Native app's own folder, the one with
> its `app.json` (Expo) or `ios/` folder and its own `package.json`, for example `apps/storybook`.
> Install the packages into that package, put `scripts/`, `build/` and `visual/` there, and run
> the scripts and the CLI from there. The stories themselves can live anywhere Storybook's
> `stories` glob finds them.

> [!NOTE]
> For Android, which is in beta, do steps 1, 2 and 4 here, then follow
> [Capture on Android](android.md): `isTargus()` is always false there.

## 1. Install the packages

```sh
yarn add -D @targus/cli @targus/react-native   # or: npm install -D / pnpm add -D
# in a monorepo, into the app's own package:
yarn workspace <app package name> add -D @targus/cli @targus/react-native
```

- `@targus/cli` is the `targus` command. It runs on your Mac and in CI, never in the app.
- `@targus/react-native` is the decorator that runs inside Storybook. Its peer dependencies are
  `@storybook/react-native` 10+, `react` 19+ and `react-native` 0.79+.

<details>
<summary><strong>Until the packages are on npm</strong>: install them from a checkout of the targus repo</summary>

The `@targus/*` packages are not published yet. Until they are, check out the targus repo
**next to** your app and build the two packages:

```sh
git clone https://github.com/maxcwolf/targus.git ../targus
(cd ../targus && yarn install && yarn workspace @targus/cli build && yarn workspace @targus/react-native build)
```

Then, in your app's `package.json`:

- Add `"@targus/react-native": "portal:../targus/packages/react-native"` to `devDependencies`
  (Yarn; with npm use `"file:../targus/packages/react-native"`) and install. The path is relative
  to the `package.json` that declares it: for an app in `apps/storybook` of a repository next to
  the targus checkout, it is `portal:../../../targus/packages/react-native`.
- Add a script `"targus": "node ../targus/packages/cli/dist/bin.js"` (same rule for the path) and
  run the CLI as `yarn targus ...` (with npm, `npm run targus -- ...`) wherever these docs say
  `npx targus ...`. **Do not run `npx targus` before the packages are on npm**: npx would look for
  a package of that name there, and run whatever it finds. Yarn runs a
  workspace's script in that workspace's folder, so `--app` and `--out` are relative to it. From
  the repository root of a monorepo, use `yarn workspace <app package name> targus ...`.
- Tell Metro to watch the package and to resolve `react` from your app, or the bundle gets two
  Reacts. This finds the package wherever it is installed, so it needs no path:

  ```js
  // metro.config.js, after `config` is created and before it is exported or wrapped
  // (for example by withStorybook, which keeps a resolveRequest set here)
  const fs = require('node:fs');
  const path = require('node:path');
  const targusPackage = path.resolve(fs.realpathSync(require.resolve('@targus/react-native')), '../..');
  config.watchFolders = [...(config.watchFolders ?? []), targusPackage];
  const upstreamResolveRequest = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const resolve = upstreamResolveRequest ?? context.resolveRequest;
    const fromTargus = context.originModulePath.startsWith(targusPackage + path.sep);
    if (fromTargus && (moduleName === 'react' || moduleName.startsWith('react/'))) {
      const fromApp = { ...context, originModulePath: path.join(__dirname, 'package.json') };
      return resolve(fromApp, moduleName, platform);
    }
    return resolve(context, moduleName, platform);
  };
  ```

  A monorepo that already sets `watchFolders` to its root still needs the line that adds the
  package: the checkout is outside the repository.

- Then run `yarn targus init`. The CLI is not a package of your app this way, so `init` writes a
  `targus.config.json`. If you prefer a `targus.config.ts`, leave out the import:
  `export default { platforms: { ... } }`.

Two side effects to expect: Yarn warns `YN0072` about `--preserve-symlinks` on every install,
which is harmless here, and `yarn install` fails on any machine without the checkout next to the
repository, CI included.

In CI, check out the targus repo beside yours (it is public, so no key is needed); the
[GitHub Actions guide](ci-github-actions.md#until-the-packages-are-on-npm) shows the steps.

</details>

## 2. Add the `withTargus` decorator

In `.rnstorybook/preview.tsx`, put `withTargus` last in `decorators`:

```tsx
import type { Preview } from '@storybook/react-native';
import { withTargus } from '@targus/react-native';

const preview: Preview = {
  decorators: [/* your other decorators, */ withTargus],
};

export default preview;
```

The decorator does three things:

- It catches a story that throws while rendering, renders nothing in its place and reports the
  error, so the story is recorded as `error` with its message instead of a screenshot of an
  error screen.
- It tells the CLI that the story is on screen, so a slow story is never photographed while the
  one before it is still showing. During a capture it first waits for the story's remote images, for
  5 seconds at most. An image that has failed by then, or is still loading, is missing in the picture, and
  the capture ends with a warning that names the story. Use images from the app's own bundle in stories:
  they are always there.
- During a capture it tells the CLI what no screenshot shows: that a spinner is turning, or that the
  app opened a native alert, action sheet or share sheet. It also mounts a story anew for each text size,
  and takes back what a story has set with `Appearance.setColorScheme`.

Last means outermost in Storybook, so `withTargus` also catches an error thrown by one of your
other decorators, such as a theme or a query client. If one of them renders nothing until it has
loaded something (fonts, translations), put that one after `withTargus`: the capture then waits
until the story itself is there. A decorator that calls `Appearance.setColorScheme` belongs before
`withTargus`. If it also has to load something first, make two decorators of it. After `withTargus`, the call is
known from one of the story only if an effect makes it before the story is there or together with it. Such a
decorator also has to set the appearance for every theme: one that only ever sets `dark` leaves the light mode
after a dark one dark.

It reports through Storybook's own channel, which only targus listens to, so it is safe to leave
on in the Storybook your team uses every day.

## 3. Switch Storybook into capture mode

The CLI drives the app over Storybook's websocket channel: it hosts the channel on port 7007 of
the Mac, and the app connects to it (the simulator shares the Mac's `localhost`; nothing outside
the Mac can connect). Turn the
channel on, and the on-device UI off, only while targus captures: `isTargus()` is true in an app
that targus launched, and false when your team opens the same Storybook by hand.

In `.rnstorybook/index.tsx`:

```tsx
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isTargus } from '@targus/react-native';
import { view } from './storybook.requires';

const StorybookUI = view.getStorybookUI({
  storage: { getItem: AsyncStorage.getItem, setItem: AsyncStorage.setItem },
  // Under targus: no sidebar or addons panel, so the story fills the screen...
  onDeviceUI: !isTargus(),
  // ...the CLI selects stories over the channel (localhost:7007 by default)...
  enableWebsockets: isTargus(),
  // ...and the app never reopens the story it showed last time.
  shouldPersistSelection: !isTargus(),
});

export default StorybookUI;
```

Keep whatever other options you already pass. A file that switches the three options on a build-time
variable of its own, such as `EXPO_PUBLIC_TARGUS`, works too, as long as the app is built with that
variable set. If you change the port (`port` here), pass the same number to the CLI with `--port`.

### Open Storybook when the app starts

targus launches the app and captures what it opens on, so the app has to open Storybook by itself. An
app whose `App.tsx` shows Storybook when a variable is set does that, and so does one that is only a
Storybook. An app with Storybook behind a button, or as a route of Expo Router (`app/storybook.tsx`),
opens on its own first screen, and the capture ends in a connection timeout.

In an Expo app, make this the entry file, `index.js`, and set `"main": "index.js"` in `package.json`.
The route can stay for daily use:

```js
import { registerRootComponent } from 'expo';

if (process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true') {
  registerRootComponent(require('./.rnstorybook').default);
} else {
  require('expo-router/entry'); // without Expo Router: registerRootComponent(require('./App').default)
}
```

In a bare app, with `@storybook/react-native` 10.4 or later, let Storybook take the place of the entry
file. Take `withStorybook` from `@storybook/react-native/withStorybook` in `metro.config.js`, end
`.rnstorybook/index.tsx` with `AppRegistry.registerComponent('<your app>', () => StorybookUI)`, and
build with `STORYBOOK_ENABLED=true`.

The scripts of [step 5](#5-build-the-simulator-app) set the variable. If yours has another name, set
that one in both.

### Keep the channel on this Mac

targus listens on `localhost:7007`. If `metro.config.js` passes `websockets: 'auto'` or a host to
`withStorybook`, Storybook writes that address into the app instead. Leave the config as it is, and
add `export STORYBOOK_WS_HOST=localhost` to both build scripts. An entry file that reads the address from
variables, [as Chromatic's guide has it](coming-from-chromatic.md#an-app-that-is-set-up-for-chromatic), is fine
as long as the two scripts do not set them.

## 4. Make stories deterministic

targus compares pixels, so a story that renders differently from one run to the next shows up as
a change nobody made. The usual causes, and their fixes:

| Cause                                         | Fix                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| "Today", "3 days ago", the current time       | Freeze the clock under targus, for example with [`mockdate`](https://www.npmjs.com/package/mockdate) (below)             |
| Random data (`Math.random`, faker, UUIDs)     | Seed it, or pass fixed props in the story                                                                               |
| Remote images or data                         | Use local fixtures. A React Native `Image` is waited for, but the network may still fail, and data that is fetched is not waited for |
| An animation that runs forever (spinners)     | `parameters: { targus: { skip: true } }`, or render a still frame under targus                                         |
| An animation that runs in, then stops         | `parameters: { targus: { delay: <ms> } }` a little longer than the animation                                             |

`isTargus()` from `@targus/react-native` says whether targus launched the app to capture it. Use it
anywhere in the app, at the top of a file or in a component: it answers at once, and is false in
every other run, in a browser, on a real device and on [Android](android.md#1-open-the-channel). Freezing the clock, in
`.rnstorybook/preview.tsx`:

```tsx
import { isTargus } from '@targus/react-native';
import MockDate from 'mockdate';

if (isTargus()) {
  // Every story sees this instant as "now" during a capture.
  MockDate.set('2026-01-15T17:00:00.000Z');
}
```

targus already takes care of the rest. During a capture:

- the app runs in English (`en-US`) and in UTC, whatever the Mac is set to;
- the simulator is in light mode, at the default text size, with a fixed status bar;
- Reduce Motion is on, and the caret of a focused input does not blink;
- a story that opens a native alert, action sheet or share sheet is captured with it, and the app is
  started again before the next one;
- a story that is taller than the screen is captured whole ([Long screens](#long-screens));
- each story is photographed three times to make sure it holds still, a tall one twice, with a longer wait before a new
  attempt, before it is called `unstable`. A story that shows a spinner always is.

Afterwards the simulator is put back as it was, also when the capture fails or you press Ctrl-C.
The exceptions: a status bar override of your own is cleared, and the
[notice services](../reference/cli.md#targus-capture) stay off.

A theme that follows the system (`useColorScheme()`, or a Storybook decorator that falls back to
`system`) therefore renders light under targus on every machine, whatever the simulator was last
set to. To review both, set `appearances: ['light', 'dark']` in the
[config file](../reference/config-file.md#platformsios), or for some stories only in
[`parameters.targus.appearances`](../reference/story-parameters.md#appearances): each story then has
a light and a dark snapshot in the same build. `--appearance dark` captures everything in dark mode
instead, as a build with its own baselines and its own check, `targus/ios (dark)`.

### Long screens

When a story does not fit the screen, targus gives Storybook's story container more height until all
of the story shows, photographs it screen by screen and joins the pictures into one tall image. A
sticky header or a tab bar is therefore in it once, where it belongs, and a list renders all of its
rows. You do not have to do anything for it. To keep a story to one screen, set
[`fullHeight: false`](../reference/story-parameters.md#long-stories).

What targus cannot show is never left out in silence. The end of the run names each story with
content that is not in its picture, and so does its page in the review UI:

| What                                                        | What you get                                                                                       |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A list or a part with a fixed height (`maxHeight`, `height`) | It keeps its height, as on a real phone, and the page around it is captured whole. Give it more room in the story to see the rest. |
| A native `Modal`                                            | One screen: iOS makes it as large as the window. Render what is in it without the `Modal` to capture that whole. |
| A story without an end, such as a feed that loads more      | It stops after 16,384 pixels, or sooner on a wide screen: 5.5 screens of an iPhone 16, 5 of an iPad mini. |
| An iPhone app on an iPad, or an app in split view           | One screen. Capture on a device whose screen the app fills.                                         |
| A story that draws itself differently wherever it is on the screen | One screen, since its parts would not fit together. |

A few things to know:

- **Stories see the height of the real screen.** `useWindowDimensions()` answers as before, so a part
  that is as high as the window stays that high.
- **What is placed on the screen is placed on the whole page.** A button at the bottom, an open sheet
  or a dialog in the middle is at the bottom or in the middle of the tall image, and a part whose
  height is a share of the screen, such as a map above a list, grows with it. Set `fullHeight: false`
  on a story that is about such a part.
- **A sheet or a toast that is closed**, and waits above or below the screen, is left out.
- **Content that loads late** is captured when it is there before the pictures are taken. Set a
  [`delay`](../reference/story-parameters.md) when it takes longer.
- **A focused text input loses its focus** in a tall story, so that neither the keyboard nor the caret
  is in the picture, and its `onBlur` runs. In a story that fits it keeps the focus.
- **A web view, a map, a multi-line input and a horizontal list** show what they show on the screen.
  targus cannot tell whether there is more in them, so nothing says so.
- It needs React Native's new architecture, `withTargus`, and Storybook's own container: with
  `storyViewWrapper: false` a story keeps to the screen, and the run says why once.

## 5. Build the simulator app

targus installs a **Release** build for the iOS simulator with the JavaScript bundled in, so no
Metro server is involved. Build it with the variable that switches Storybook on set, so the bundle
contains Storybook.

`targus init` writes the two scripts for your app. These are the ones for an Expo app that opens
Storybook with `EXPO_PUBLIC_STORYBOOK_ENABLED`. The first makes the whole app, `build/Storybook.app`:

<details>
<summary><code>scripts/build-ios-sim.sh</code></summary>

```sh
#!/usr/bin/env bash
# Builds build/Storybook.app, the app targus captures: a Release build for the iOS simulator with
# Storybook and the JavaScript in it. Run it again when native code changed, such as after adding a
# package with some; for a change to JavaScript, scripts/bundle-js.sh takes seconds.
set -euo pipefail
cd "$(dirname "$0")/.."

# What makes the app open its Storybook, and Storybook leave port 7007 to targus.
export EXPO_PUBLIC_STORYBOOK_ENABLED=true
export STORYBOOK_SERVER=false
export LANG=en_US.UTF-8
# scripts/bundle-js.sh makes the bundle, at the end, so every capture gets it in the same way.
export SKIP_BUNDLING=1

# An ios/ folder that git ignores is Expo's: it is made again, with what is native in the app now.
# One that you commit is yours: only its pods are installed.
is_generated() {
  git check-ignore -q ios 2> /dev/null && ! git ls-files --error-unmatch ios > /dev/null 2>&1
}
if [ ! -d ios ] || is_generated; then
  EXPO_NO_GIT_STATUS=1 npx expo prebuild --platform ios
else
  (cd ios && pod install)
fi
workspace=$(ls -d ios/*.xcworkspace | head -n 1)
name=$(basename "$workspace" .xcworkspace)

mkdir -p build
echo "building $name for the simulator, which can take 10 minutes; the log is build/xcodebuild.log"
xcodebuild \
  -workspace "$workspace" \
  -scheme "$name" \
  -configuration Release \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/derived \
  ONLY_ACTIVE_ARCH=YES ARCHS="$(uname -m)" COMPILER_INDEX_STORE_ENABLE=NO \
  build > build/xcodebuild.log 2>&1 || {
  echo "the build failed: see build/xcodebuild.log" >&2
  grep -E '(error|fatal):' build/xcodebuild.log | sort -u | head -n 20 >&2 || true
  exit 1
}

rm -rf build/Storybook.app
cp -R "build/derived/Build/Products/Release-iphonesimulator/$name.app" build/Storybook.app
bash scripts/bundle-js.sh
```

</details>

The native build takes minutes. When only JavaScript changed, the second puts a new bundle into the
app that is there, in seconds:

<details>
<summary><code>scripts/bundle-js.sh</code></summary>

```sh
#!/usr/bin/env bash
# Bundles the JavaScript and puts it into build/Storybook.app.
set -euo pipefail
cd "$(dirname "$0")/.."

app=build/Storybook.app
[ -d "$app" ] || { echo "$app is not built: run scripts/build-ios-sim.sh first" >&2; exit 1; }

# What makes the app open its Storybook, and Storybook leave port 7007 to targus.
export EXPO_PUBLIC_STORYBOOK_ENABLED=true
export STORYBOOK_SERVER=false

rm -rf build/bundle && mkdir -p build/bundle/assets
entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" ios relative | tail -n 1)
npx expo export:embed --platform ios --dev false --entry-file "$entry" \
  --bundle-output build/bundle/main.jsbundle --assets-dest build/bundle/assets

cp build/bundle/main.jsbundle "$app/main.jsbundle"
cp -R build/bundle/assets/. "$app/"
echo "$app has the current JavaScript"
```

</details>

- **Both set the same variables.** The bundling step must see the environment of the native build, or
  the app's config resolves differently and the bundle drifts from the binary. If your variable has
  another name, change it in both.
- **In a bare app**, `init` writes the same scripts with `pod install` in place of `expo prebuild`, and
  `react-native bundle` in place of `expo export:embed`.
- **Xcode** has to be a release that your Expo SDK supports. With an older one the build can fail inside
  Expo's own native modules ([Troubleshooting](troubleshooting.md#the-xcode-build-fails-inside-a-dependency)).
- **A build of your own**, from EAS or fastlane, works too, as long as it is a Release build for the
  simulator with Storybook in it. Name its `.app` as `app` in the
  [config file](../reference/config-file.md#platformsios).

CI caches the native app and runs only the bundling step on most builds; the
[GitHub Actions guide](ci-github-actions.md) shows how.

## 6. Check it

Capture a few stories; `targus capture` boots the simulator itself. Nothing is uploaded, and no
token is needed:

```sh
npx targus capture --out visual/current --limit 3
open visual/current
```

This takes the app and the simulator from the [config file](../reference/config-file.md#platformsios):
`app: 'build/Storybook.app'` and `devices: ['iPhone 16']`. Another iOS version renders differently, so
set `runtime` there too when your Mac and your CI have different ones.

Each story is a `<storyId>.png` in `visual/current`, next to a `manifest.json`. If a screenshot
shows the Storybook sidebar, [capture mode](#3-switch-storybook-into-capture-mode) is not on. If the command
waits and then times out on the connection, see
[Troubleshooting](troubleshooting.md#the-app-never-connects).

Add `visual/` to `.gitignore`.

## Next

[Run it in CI](ci-github-actions.md), so every pull request gets a `targus/ios` check.
