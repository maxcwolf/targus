# Capture only what changed

`targus run --only-changed` captures the stories a change can have affected, and keeps the images of
the others. On a pull request that edits one component, that is a few stories instead of all of
them. When nothing a story uses has changed, no simulator is started.

It works without git: targus compares the code that was bundled into the app, or into the web
Storybook, with the code of the build it compares images with. Whatever it cannot compare, it
captures, and the run says why.

An Android capture ([beta](android.md)) still takes every story, and says so.

## Set it up

Two steps put the list of bundled files into the bundle, one for each platform you capture. Each needs
to be done once.

**iOS**, in `metro.config.js`. `withTargusMetro` goes around everything else:

```js
const { withTargusMetro } = require('@targus/react-native/metro');

module.exports = withTargusMetro(withStorybook(config, { enabled, configPath: './.rnstorybook' }));
```

It changes only a release bundle that has Storybook in it. The app you ship stays as it is.

**Web**, in `.storybook/main.ts`. It needs a Storybook that is built with Vite:

```ts
addons: ['@targus/cli'],
```

`@targus/cli` has to be installed in the project, as a dev dependency: `storybook build` only prints a
warning when it cannot find an addon. If you run the CLI from a checkout of targus, give the path to the
file from the `.storybook` folder instead: `'../../targus/packages/cli/dist/storybook/preset.js'`.

Then turn it on, with the flag or for every run in the [config file](../reference/config-file.md):

```sh
npx targus run --only-changed --device "iPhone 16" --app build/Storybook.app
```

The first run after the setup captures everything, because the baseline has no list yet. Every
`targus run` stores its list, with or without the flag, so the next build of the default branch
gives your pull requests something to compare with.

## Keep the app out of the Storybook bundle

An `App.tsx` that shows either your app or Storybook usually imports both. Then every file of the app
is loaded before the first story, and each change in one captures everything. The run says so: "The
app itself is bundled with Storybook, so any change in it counts."

With `@storybook/react-native` 10.4 or later, let Storybook replace the app's entry. In
`metro.config.js`, take `withStorybook` from another path, and keep the switch you have:

```js
const { withStorybook } = require('@storybook/react-native/withStorybook'); // not .../metro/withStorybook

module.exports = withTargusMetro(
  withStorybook(config, {
    enabled: process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true',
    configPath: './.rnstorybook',
  }),
);
```

`.rnstorybook/index.tsx` is then the entry, so it registers itself:

```tsx
import { registerRootComponent } from 'expo';
// ...
registerRootComponent(StorybookUI);
```

The build scripts stay as they are. The branch for Storybook in `App.tsx` is no longer used, and can
go.

With an earlier version, or if you want to keep one entry file, load only one of the two there.
Metro leaves out the branch that is not taken:

```js
// index.js
import { registerRootComponent } from 'expo';

if (process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true') {
  registerRootComponent(require('./.rnstorybook').default);
} else {
  registerRootComponent(require('./App').default);
}
```

An app that uses `expo-router` requires `expo-router/entry` in the second branch, and names this file
as `main` in its `package.json`.

## What is captured

| You change                                             | targus captures                                    |
| ------------------------------------------------------ | -------------------------------------------------- |
| a component, or an image or a stylesheet it uses       | the stories that use it, however far away           |
| a story file                                           | its stories                                        |
| the theme, a decorator, the preview file               | everything                                         |
| an installed package                                   | the stories that use a file of it that differs      |
| only the lockfile, a README, a comment, a type         | nothing                                            |
| native code, `Info.plist`, a native package            | everything on iOS                                  |
| a static file of the web Storybook, `preview-head.html` | everything on the web                              |
| what a Vite plugin does to a finished file             | the stories that load the file                     |
| the type of simulator, its iOS, the browser, the operating system, the targus version, `--viewport`, `--settle`, the `appearances` and `contentSizes` of the config file | everything |

Some stories are captured although their code is the same, because the build compared with has no
accepted image of them: they are new, unstable, failed there, or still wait for a review. A story
that is always unstable is captured in every run. Make it still, or leave it out with
[`parameters.targus.skip`](../reference/story-parameters.md).

The default branch always captures everything, so each merge checks all stories once.
`--only-changed=always`, or `onlyChanged: 'always'`, includes it. Do that only if something else, such
as a nightly run with `--no-only-changed`, still captures everything.

In the review the stories left out are **Skipped**, with the image they keep. They do not make the
build partial, so it can be a baseline.

## What the run says

```
only-changed: compared with build #41 (d9e7a64)
  2 modules differ:
    src/ui/components/Card.tsx            4 story files
    node_modules/@example/charts (3)      1 story file
  they are used by 5 of 23 story files
only-changed: capturing 19 of 94 stories, 75 not affected
  2 of them only because build #41 has no accepted image of them: list--empty, list--long
```

`--json` has the whole lists. When everything is captured, there is one line with the reason:

- **`src/ui/theme.ts is loaded by every story (…)`**: the way in brackets is the shortest one from the
  start of the bundle to the file. If you did not expect it there, see
  [Keep the app out](#keep-the-app-out-of-the-storybook-bundle).
- **`the native app is not the one of build #41 (…)`**: the files that differ are named. A rebuild of
  the same source is recognised as the same, as long as it is built in a folder with the same path.
- **`the browser changed: …`**, or the simulator, the operating system, the viewport and so on: pin the
  version in CI. The simulator is compared by its type, so a name of your own makes no difference.
- **`… is not that of build #41, though the code in it is`**: a plugin of the bundler writes something
  else into the file in each build, or after a change that no module shows. A time or a build number
  there makes every run capture everything.
- **`environment variables that the code reads changed (…)`**: a build number or a commit that a
  component shows does this in each run. Give it a fixed value in the Storybook build.
- **`this app was bundled without withTargusMetro`**, or **`without the @targus/cli addon`**: see
  [Set it up](#set-it-up).
- **`build #41 has no module list`**: it was made before the setup. The next build of the default
  branch has one.
- **`the story paths do not match the bundled files`**: run the bundler from the folder that has
  `.rnstorybook` or `.storybook`.

## Limits

- **Only the bundle is compared.** targus does not see a server, the network, the clock or the fonts
  installed on the machine that runs the browser. Make [stories deterministic](prepare-your-app.md).
- **All story files are loaded when the app starts.** A story file that changes something global while
  it is loaded can change the stories of another file, which targus does not notice. The full run on
  the default branch does.
- **Metro's cache does not know about `EXPO_PUBLIC_*`.** After you change such a value, Metro can put the
  old one into the bundle. targus then sees no change, and there is none in the app either. Bundle with
  `--reset-cache` when a value changes.
- **Changes that a plugin makes to a finished file are found where nothing else in that file changed.**
  In a file with a changed module, or a changed list of stories, they cannot be told apart from it.
  On iOS the whole app is one such file.
- **Web Workers count for every story** with Vite 5 to 7. With Vite 8 they count for the stories that
  use them.
- **A new Tailwind or NativeWind class captures everything**, because all classes are in one stylesheet
  that the preview loads.
- **A file that exports many components ties them together.** A story that imports `Button` from
  `../ui` uses everything that `../ui` exports. Import `../ui/Button` to capture less.
- iOS needs an app that has its JavaScript in it, as the scripts in
  [Prepare your app](prepare-your-app.md#5-build-the-simulator-app) build it. A web Storybook has to
  be a directory, not an address, and built with Vite.
