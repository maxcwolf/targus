# Story parameters

A story can tell targus to leave it out, to wait longer before its screenshot, how to compare it, or
to capture it in dark mode or at other system text sizes, with `parameters.targus`. The CLI reads
them from Storybook before the story renders.

```tsx
export const Loading: Story = {
  // A spinner never holds still: leave it out of capture. It is not an error.
  parameters: { targus: { skip: true } },
};

export const Entering: Story = {
  // Wait 800 ms after the story renders before the first screenshot, instead of --settle.
  parameters: { targus: { delay: 800 } },
};
```

Set them on a story, or on a component's `meta` to apply them to every story of that component,
or in `.rnstorybook/preview.tsx` to apply them to every story, as with any Storybook parameter.
The type is exported as `TargusParameters`:

```ts
import type { TargusParameters } from '@targus/react-native';

const targus: TargusParameters = { delay: 500 };
```

| Parameter | Type                         | Default            | Effect                                                                                                                           |
| --------- | ---------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `skip`    | boolean                      | `false`            | The story is selected but never screenshotted or submitted, and nothing it throws counts as an error. It is listed as `skipped` in the capture and run summaries, and keeps its baseline. |
| `delay`   | milliseconds, 0 to 10000     | `--settle` (300)   | Replaces the settle wait for this story. A stability retry doubles it, as it doubles `--settle`.                               |
| `diffThreshold` | number, 0 to 1         | `0.063`            | How far apart two colours may be and still be the same. See [How a story is compared](#how-a-story-is-compared). |
| `diffIncludeAntiAliasing` | boolean      | `false`            | Count pixels that differ only by anti-aliasing.                                                                               |
| `fullHeight` | boolean                   | `true`             | Device only: a story that is taller than the screen is captured whole. `false` captures the screen. See [Long stories](#long-stories). |
| `modes`   | object of named modes        | none               | The story is captured once per mode, each its own snapshot. See [Modes](#modes). |
| `appearances` | list of `light`, `dark`  | [the project's](config-file.md#platformsios) | Device only: the story is captured in the other appearance too, as its own snapshot. See [Appearances](#appearances). |
| `contentSizes` | list of sizes           | [the project's](config-file.md#platformsios) | Device only: the story is captured again at each system text size, each its own snapshot. See [Content sizes](#content-sizes). |

A value of the wrong type or out of range makes the story an `error` that names the field, so a
typo cannot silently change what is captured. A story with `skip: true` is skipped whatever its other
parameters say.

## How a story is compared

A story is `changed` when more than 20 of its pixels differ from the baseline, or when its size did.
Two parameters say when a pixel differs. They have the names and the meaning they have in
`parameters.chromatic`:

```tsx
export const Photo: Story = {
  // A gradient that dithers a little differently each time.
  parameters: { targus: { diffThreshold: 0.2 } },
};

export const Divider: Story = {
  // One light grey next to another: find a smaller difference.
  parameters: { targus: { diffThreshold: 0.02 } },
};
```

- `diffThreshold` is the colour tolerance of one pixel: `0` is an exact match, `1` accepts anything.
  At the default, `0.063`, white and iOS's grouped background `#F2F2F7` are the same colour.
  So are a cream page `#FFFCF7` and a pale blue bubble `#EBF3FA` on it: when only the corners of that bubble
  get rounder, the story is `unchanged`, although its dark variant is `changed`. With pale colours like
  these, set `0.03` for the story, or in `.rnstorybook/preview.tsx` for the whole project.
- `diffIncludeAntiAliasing: true` also counts the smoothed edges of text and shapes, which are left
  out by default because they move with sub-pixel positions.

Neither changes the limit of 20 pixels. That is a
[setting of the project](../guide/project-settings.md#general).

## Long stories

A story that is taller than the screen, or that is a list with more rows than fit, is captured whole:
one tall image, with everything below the fold in it. How that works, and what it cannot show, is in
[Long screens](../guide/prepare-your-app.md#long-screens). To capture only what the screen shows:

```tsx
export const Feed: Story = {
  parameters: { targus: { fullHeight: false } },
};
```

targus then does not look for hidden content either, so nothing says that some is missing. Set it in
`.rnstorybook/preview.tsx` for a whole project. A web capture takes a story whole in any case, and
does not look at `fullHeight`.

## Stories written for Chromatic

What a story does not set in `parameters.targus` is read from `parameters.chromatic`, on a device and
on the web, so stories written for Chromatic work unchanged:

| `parameters.chromatic`       | Effect                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------- |
| `disable`, `disableSnapshot` | As `skip`. `parameters.targus.skip: false` captures the story all the same.       |
| `delay`                      | As `delay`, up to 15000 ms; a longer one is cut to that.                          |
| `modes`                      | As `modes`.                                                                       |
| `viewports`                  | A list of widths: one mode for each, named `320px`. `modes` wins when both are set. |
| `ignoreSelectors`            | The areas of the elements these CSS selectors match are not compared.             |
| `diffThreshold`, `diffIncludeAntiAliasing` | As the [parameters of the same name](#how-a-story-is-compared). |
| `cropToViewport`             | `true` is `fullHeight: false`, on a device only.                                  |

A key that `parameters.targus` sets too is not looked at, so set it there to use another value for
targus only, or `modes: {}` for none.

`modes`, `viewports` and `ignoreSelectors` count on the web only: they name globals, sizes and elements
of the web Storybook. A device captures the modes of `parameters.targus`.

targus ignores other keys. A web run ends with a warning that names those that ask for something it
does not do, and how many stories set them.

A skipped story is not waited for, so it may throw or need a backend. A device still renders it, so
there it must not block JavaScript for ever.

## Modes

A mode is a set of Storybook globals, and optionally a viewport, that a story is captured in.
Each mode becomes its own snapshot, reviewed and approved on its own, named after the mode:

```tsx
export default {
  component: Button,
  parameters: {
    targus: {
      modes: {
        light: { theme: 'light' },
        dark: { theme: 'dark' },
        phone: { theme: 'light', viewport: { width: 390, height: 844 } },
      },
    },
  },
};
```

- Every key except `viewport` and `disable` is a Storybook global. Its value can be anything JSON
  holds, such as `backgrounds: { value: '#1E1E1E' }`. The project has to declare the global, in
  `initialGlobals` or `globalTypes` of `.storybook/preview`; one that it does not is an error, since
  the capture would show the default under the mode's name.
- `viewport` is a width in CSS pixels (`390` or `'390px'`), an object with a `width`, a `height` or
  both, or the name of a viewport in `parameters.viewport.options` (`viewport.viewports` before
  Storybook 9). Storybook's own names (`mobile1`, `mobile2`, `tablet`, `desktop`) work when the
  project configures none. A side that is not given is the run's.
- `disable: true` turns a mode off, for example one inherited from `preview.tsx`. A story whose
  modes are all disabled is skipped. `modes: {}` is no modes at all.
- Mode names are up to 60 characters. The capture writes `<story id>@<mode>.png`, and summaries
  name the snapshot `<story id>@<mode>`.

A story without modes is captured once, as before, with the default globals.

On a device a mode is its globals, and the project declares them in `.rnstorybook/preview`:

- targus changes the globals of the running app, draws the story again from the start, runs its
  [play function](../guide/play-functions.md) again, and puts the globals back before the next
  story.
- `viewport` is ignored: a phone has one. Modes that differ in nothing else are captured once, under
  the first name, and a story whose modes only name viewports has no modes there.
- A mode's globals are what your own decorators read. To see the app in the system's dark mode, use
  [`appearances`](#appearances).

## Appearances

On a device, `appearances` captures a story in the system's light and dark mode within one run. The
app follows as it does for a user, through `useColorScheme()`.

```tsx
export default {
  component: TodoList,
  parameters: { targus: { appearances: ['light', 'dark'] } },
};
```

- The story is captured in the appearance of the run first (`--appearance`, default `light`), as
  before. The other one adds a snapshot named after it: `todolist--default@dark`. Listing the run's
  own appearance adds nothing.
- To capture every story in both, set
  [`platforms.ios.appearances`](config-file.md#platformsios) once instead. A story's own list takes
  its place, and `appearances: []` leaves that story at one.
- On Android (beta) `platforms.android.appearances` is the list, and the app is launched again for the
  other appearance: see [Capture on Android](../guide/android.md#what-is-different-from-ios).
- An app whose `Info.plist` sets `UIUserInterfaceStyle` (`userInterfaceStyle` in Expo's `app.json`)
  to `Light` or `Dark` does not follow the system. Its dark capture is the same picture, and the capture
  prints a warning. Set it to `Automatic`.
- A web capture ignores `appearances`: use a [mode](#modes) that sets your theme's global.

A story with several of these is captured in every combination: each mode, in each appearance, at
each text size. The snapshot's name joins whatever is not the default, in that order: `dark`, `ax5`,
`dark-ax5`, `compact-dark-ax5` for the mode `compact`. If a mode's own name makes two of them equal,
such as a mode named `dark` beside the dark appearance, that snapshot is an error until you rename
the mode.

## Content sizes

On a device, `contentSizes` captures a story again with the system text size changed: the
setting a user picks under Settings > Accessibility > Larger Text. targus sets it on the
simulator, screenshots the story, and puts it back, so the capture shows how the app itself
answers larger text.

```tsx
export default {
  component: TodoList,
  // The default capture, and one more at the largest accessibility size.
  parameters: { targus: { contentSizes: ['ax5'] } },
};
```

| Size   | iOS content size category                 |
| ------ | ----------------------------------------- |
| `xs`   | extra-small                               |
| `s`    | small                                     |
| `m`    | medium                                    |
| `l`    | large: the default, which every run pins  |
| `xl`   | extra-large                               |
| `xxl`  | extra-extra-large                         |
| `xxxl` | extra-extra-extra-large                   |
| `ax1`  | accessibility-medium                      |
| `ax2`  | accessibility-large                       |
| `ax3`  | accessibility-extra-large                 |
| `ax4`  | accessibility-extra-extra-large           |
| `ax5`  | accessibility-extra-extra-extra-large     |

- The story is still captured as before, at the default size. Each size in the list adds a
  snapshot named `<story id>@<size>` (`todolist--default@ax5`), reviewed and approved on its own.
- The story is mounted anew for each size, as if it had been opened at that size, and its
  [play function](../guide/play-functions.md) runs again.
- `l` in the list adds nothing, and a size listed twice is captured once.
- [`platforms.ios.contentSizes`](config-file.md#platformsios) sets the sizes for every story. A
  story's own list takes its place, and `contentSizes: []` leaves that story at the default size.
- On Android (beta) the list is `platforms.android.contentSizes`, and each size is a
  [font scale](../guide/android.md#what-is-different-from-ios) for which the app is launched again.
- A component that caps its own scaling (`maxFontSizeMultiplier`) shows that cap in the capture.
- A web capture ignores `contentSizes`: a browser has no such setting. To capture a web story at
  another font scale, use a [mode](#modes) that sets the global your decorator reads.
- A size that is not in the table makes the story an `error` that names it.

## When to use which

- **The story animates forever** (spinner, shimmer, looping Lottie): `skip: true`, or render a
  still frame of it under targus.
- **The story animates in, then holds still** (a sheet sliding up, a fade): `delay` a little
  longer than the animation.
- **The story shows the current time, a random value or remote data**: neither. Make it
  deterministic instead; see [Make stories deterministic](../guide/prepare-your-app.md#4-make-stories-deterministic).
