# Dark mode and text sizes

Many of the bugs that nobody sees in review are in dark mode, or on the phone of somebody who has made the
text larger. targus captures your stories in both, from the stories you have.

## Turn it on

For every story, in the [config file](../reference/config-file.md#platformsios):

```ts
// targus.config.ts
import { defineConfig } from '@targus/cli';

export default defineConfig({
  platforms: {
    ios: {
      app: 'build/Storybook.app',
      devices: ['iPhone 16'],
      appearances: ['light', 'dark'],
      contentSizes: ['ax5'],
    },
  },
});
```

- **`appearances`** switches the system's light and dark mode, as a user does in Settings.
- **`contentSizes`** switches the system's text size. `ax5` is the largest one, where layouts break first.
  The [table of sizes](../reference/story-parameters.md#content-sizes) has the others.

Each is a snapshot of its own in the same build, under the story's name, with its own baseline. Both
together make four of every story:

```
1/2 components-emptystate--default render=2ms total=1869ms
1/2 components-emptystate--default@ax5 render=0ms total=2906ms 1079 pt tall (2 shots)
1/2 components-emptystate--default@dark render=0ms total=6786ms
1/2 components-emptystate--default@dark-ax5 render=0ms total=3061ms 1079 pt tall (2 shots)
```

The pull request that turns it on has every new snapshot to approve once: look through them, then
**Approve all**.

## Only for some stories

Four snapshots take at least four times as long as one. To keep a run short, leave the config alone and
ask for them where they matter, on a story or in the `meta` of a component:

```tsx
export default {
  component: TodoList,
  parameters: { targus: { appearances: ['light', 'dark'], contentSizes: ['ax5'] } },
};
```

A story's own list takes the place of the one in the config, so `appearances: []` leaves a story out.
On a pull request, [`--only-changed`](only-changed.md) helps more than either.

## If the dark picture looks light

```text
warning: the app stays in light mode whatever the simulator is set to, so captures in the other one show it in light mode too: ...
```

- **The app does not follow the system.** Set `userInterfaceStyle` to `automatic` in Expo's `app.json`, or
  remove `UIUserInterfaceStyle` from `Info.plist`, and build the app again: it is a native setting.
- **Something calls `Appearance.setColorScheme`.** In the app or in `preview.tsx` it holds for every story. In a
  story or a decorator it holds for as long as that story is on screen, whose dark picture then is the
  same as the light one. The summary at the end of the capture names those snapshots:

  ```text
  warning: 2 snapshots were captured in light mode in place of dark, because the story or a decorator sets it with Appearance.setColorScheme: ...
  ```

  Remove the call, capture the theme with a [mode](../reference/story-parameters.md#modes), or give the story
  `appearances: []`.
- **Your Storybook sets a theme itself**, in a decorator or a global. Have it follow `useColorScheme()`, or
  capture the global with a [mode](../reference/story-parameters.md#modes).

If only one story does not follow, that picture is an error, and the others are as they should be: the message
says which story it is.

A text that does not grow has `allowFontScaling={false}` or a `maxFontSizeMultiplier`. That is what your
users see too.

## On the web and on Android

A browser has neither setting, so a web story uses a [mode](../reference/story-parameters.md#modes): a set of
Storybook globals, such as the one that your theme decorator reads. Android, [in beta](android.md), has the
same two keys under `platforms.android`.
