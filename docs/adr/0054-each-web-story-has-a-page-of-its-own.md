# 0054. Each web story has a page of its own, and the capture shows all it drew

## Status

accepted

## Date

2026-12-26

## Context

ADR 0037 captured every web story on one browser page, one after the other, cropped to
`#storybook-root`. Used on real Storybooks, that gave wrong pictures and lost runs:

- A story that blocked the page, or an image whose server never answered, stopped the run or made
  every later story fail. What one story stored in the browser changed what the next one drew.
- A dialog, menu or tooltip that a component puts in `document.body` (a portal, which React Native
  Web's `Modal` is too) was cut off without a word.
- Data that arrived after the first render was captured as "loading", and an error thrown after it
  as a picture of Storybook's error page.
- A story that Chromatic leaves out still had to render, and one that only renders in a mode could
  not be captured at all. `isChromatic()` was false.
- Two runs differed by a shade in a few edges and glyphs.

## Decision

We will give each story, and each of its modes, a new page in a browser context of its own.

- **Stories share nothing.** No cookies, storage or cache reach the next story. The page is closed
  before the next one opens, whatever state it is in. Every question put to a page has a time
  limit, so a story that hangs or crashes its page is one `error`.
- **Several at a time.** `--concurrency` pages are open at once: half the processors, from 2 to 8,
  by default. The manifest lists stories in the order of the Storybook's index.
- **Parameters first.** They come from the preview's story store before the story renders. A
  skipped story is never waited for, and one with modes is rendered only in its modes.
- **Each parameter on its own.** `skip`, `delay` and `modes` come from `parameters.targus` when it
  sets them, else from `parameters.chromatic`. Before, any `parameters.targus` turned off all of
  `parameters.chromatic`, so a setting for a device changed the web capture. The run ends with a
  warning that counts the `parameters.chromatic` keys targus does not support.
- **Globals are checked.** Storybook's URL drops some values and changes others (`brand/dark`,
  `'2'`). Once the story has rendered, the globals in force are compared with the mode's, and set
  over the channel when they differ. A global the project does not declare is an error.
- **`chromatic=true`** is in the address, which is what `isChromatic()` looks for.
- **Loaded means quiet.** After the render event targus waits for fonts and images, lazy ones
  included, then until no request has been under way for 150 ms, for at most 5 seconds. An image or
  font that does not arrive within the render timeout is an error that names it.
- **The picture holds everything the story drew.** It is the box around the root and every visible
  element elsewhere in the body that draws something, in shadow roots too. Of what is in a scroll
  box, only the part it shows counts. When something has a fixed position, the box also holds the
  whole viewport, since such an element is laid out against it. Storybook's own elements, hidden
  ones, text for screen readers only and empty layers do not count.
- **Animations stop before the story is measured**, where the screenshot shows them: finite ones at
  their end, endless ones at their start. Otherwise the box of a spinner in a portal would be
  another one each time, and the story never stable.
- **Late errors count.** An error the preview reports up to the last screenshot fails the story.
- **A broken preview stops the run.** When the preview does not start for the first three stories,
  it will not for the others.
- **Chromium runs with `--disable-partial-raster`.** By default it redraws only the part of a tile
  that changed, over the last picture, and how much that is depends on timing. With the flag, runs
  over 94 stories were byte-identical, two at a time or eight.
- **Ignored regions** are the boxes of `[data-targus="ignore"]`, `[data-chromatic="ignore"]`,
  `.chromatic-ignore` and `parameters.chromatic.ignoreSelectors`, in pixels of the screenshot.

## Consequences

### Positive

- One bad story costs one story.
- A run is several times faster: 94 stories took 12 seconds instead of 66 on a 16-core machine.
- `--filter` gives the same picture as a full run.

### Negative

- A story whose dialog or fixed element was cut off changes once, from the root to the viewport.
- Every page loads the Storybook again, which costs about 0.1 seconds per story.
- A story that keeps a request open for ever, such as a long poll, waits 5 seconds.
- An element that is positioned inside the root but drawn outside of its box is still cut off, as
  before: it is not a portal, and nothing says whether it is meant to be seen.
- We depend on more of Storybook's preview: `userGlobals`, `updateGlobals` and `configError`.

## Alternatives considered

- **One page, with its storage cleared between stories.** Faster by about 0.1 seconds a story, but
  timers, workers, a blocked thread or a crash still reach the next story.
- **Always capture the viewport.** Simple, and shows every dialog. A small component would be a few
  pixels in a large white image, and a tall page would be cut off.
- **Give up when the network is not quiet in time.** A long poll or a stream that is part of a
  working story would then be an error. Fonts and images are, since their absence is visible.
