# 0055. An unchanged story may differ by a few pixels, not by a share of the image

## Status

accepted

## Date

2026-12-26

## Context

A story was `unchanged` when at most 0.1% of its pixels differed (ADRs 0003 and 0028). The share is
of the whole image. A web capture is cropped to the story, so the share means something there. A
device capture is the full screen: on an iPhone 16 (1179x2556) 0.1% is 3013 pixels. A date label that
changed from "Today" to "February 12, 2026" differs by 2930 pixels, a select that changed its value
by 2876, and a text field that gained an icon and another placeholder by 2540. All three passed as
unchanged, and the image nobody reviewed became the next baseline.

Four more faults sat around the same rule:

- A capture that grew by a row passed when the row was under 0.1% of the image.
- iOS draws the home indicator over every app in a shade that depends on the screen before it. That
  is 5790 differing pixels after a story that focused an input: more than the labels above.
- A story with a spinner never settles, so it was `unstable`, and an unstable story was not judged at
  all. A regression beside the spinner never asked for review (ADR 0030 only kept it out of the
  baseline).
- A story could not say how it is diffed, though stories written for Chromatic do
  (`diffThreshold`, `diffIncludeAntiAliasing`).

How much do two captures of the same story differ? We measured it with two pairs of full runs of the
demo app on an iPhone 16 with iOS 18.3, 113 captures each. In both pairs every story without a native
spinner, 107 of them, had the same bytes: **0 pixels** of noise. In the second pair the six captures
with a spinner differed by up to 7104 pixels. Leaving out the cells in which they moved, as decided below, brought
all of them to 0, except one that a run had taken for settled, because two screenshots happened to
show the same frame.

## Decision

We will count differing pixels, and leave out of the count what is not the story.

- **The limit is a number of pixels.** `compareSnapshot` takes `diffPixels`, the pixels that differ
  and are not anti-aliasing, and `maxDiffPixels`. A story is `unchanged` when `diffPixels` is at most
  that. The default is 20 (`defaultMaxDiffPixels`; the API's `MAX_DIFF_PIXELS`). It is above the
  measured noise, to allow for a runner with another GPU, and far under the smallest real change we
  looked at: a dot 8 points wide is over 400 pixels. `projects.max_diff_pixels` replaces the default
  for one project. The ratio is still stored, for display.
- **The server still owns it** (ADR 0028). `POST /api/builds` returns `maxDiffPixels`, the CLI judges
  with it and sends it back with the results, and the server refuses any other. `targus compare`,
  which has no server, takes `--max-diff-pixels`.
- **Another size is a change**, whatever the number of pixels. The CLI sends `sizeChanged`.
- **A story says how it is diffed.** `parameters.targus.diffThreshold` is the colour tolerance (0 to
  1, default 0.063) and `diffIncludeAntiAliasing` counts smoothed edges too. Both are stored with the
  snapshot. They change the measurement, never the limit.
- **Each parameter falls back to Chromatic on its own.** A story that sets
  `parameters.targus.contentSizes` no longer loses the `delay` or `modes` it sets for Chromatic. A
  viewport that a mode names is looked up in the Storybook, and a global may be any JSON value.
- **Regions can be left out.** A result lists `ignoredRegions`, rectangles in image pixels that the
  diff skipped in both images. They come from the channel (`StorybookChannel.ignoredRegions`, what
  the story marks), from the system and from movement, below. Pixels outside the area the two images
  share always count, so a region cannot hide a size change. The images are never repainted: a
  reviewer sees what was captured.
- **The home indicator is left out** on iOS. Its place is computed from the size of the image: on a
  phone without a home button from the width, on an iPad from a table. A screen that is not known has
  none left out.
- **An unstable story is judged on what held still.** The CLI compares every screenshot it took of
  the story, and leaves out the 16 pixel cells in which any two differ, and the cells around them. If
  the rest is within the limit, the story is `unstable` as before. If not, it is `changed` and asks
  for review. When over half of the image moved, or the movement cannot be described in 20
  rectangles, nothing says what held still, and the story stays `unstable` unjudged.
- **`blank` looks at the app, not at the system.** On iOS a capture is blank when it has one colour
  between the status bar and the home indicator (bottom 4.2%), without 3% at each side, where the
  corners of the screen are. The status bar of an iPhone without a home button comes from a table, by
  the height of the screen, since it is between 44 and 68 points tall: 7% of the height, as we had it
  first, ends 2 pixels too early on an iPhone 17, and 8% hides a line of text at the top of an iPhone
  17e. A tall screen that is not in the table gets 7%. The status bar is the top 3% of any other screen:
  with 7% an iPad's small components were taken for a blank capture. A web capture has no such margins
  and is judged whole.

## Consequences

### Positive

- A label, an icon or a badge that changes on a full-screen capture asks for review.
- The rule means the same for a full screen and for a button cropped to 80 pixels.
- A regression beside a spinner is found in the build that made it.
- Stories that set a Chromatic tolerance are diffed as they were there.

### Negative

- The first build after the upgrade can show changes that used to pass, in stories that had drifted
  from their baseline by less than 0.1%.
- The contract breaks. `threshold` is `maxDiffPixels` in both directions, so the CLI and the server
  are upgraded together, and a build that is open while the server is upgraded has to be run again.
- An environment that does add noise (another GPU, an app that renders text on a different subpixel)
  sees every small difference. `max_diff_pixels` per project is the remedy, after its cause.
- A large area that shifts by less than the colour tolerance is still unchanged: white to iOS's
  `#F2F2F7` is within 0.063, as in Chromatic. A story can set a lower `diffThreshold`.
- A spinner whose two screenshots happen to show the same frame counts as settled, and is `changed`
  when the baseline shows another one (2 of 24 spinner captures we took). Large spinners already did
  this; the lower limit adds the small ones. The remedy is in the stability check, a third
  screenshot, and not in a higher limit.
- What is under a region that moved, in a story that never settles, is not compared. The union over
  all screenshots includes content that merely arrived late.
- An approved change of a story that never settles is approved for one image. The next capture of it
  has other bytes, so where the approval is what decides, on `main` after the merge, it is asked for
  again.
- The place of the home indicator was measured on iOS 18.3 and has to be measured again when Apple
  changes it, and the iPad table grows with new sizes. So does that of the status bars: on a new iPhone
  whose bar is taller than 7%, a story that renders nothing is not reported as blank until it is listed.

## Alternatives considered

- **No tolerance at all** (0 pixels). What we measured allows it on one machine. Between runners we
  have no measurement, and one pixel of noise in one of several hundred stories blocks a build.
- **A share of the story's content instead of the screen.** It needs to know which pixels are
  background, and a full-screen story has the old problem back.
- **A lower ratio.** 0.001% is 30 pixels of a phone screen and less than one of a small button.
- **Repaint the home indicator in the capture.** The hash would then be equal too, but the image
  would no longer be what the device showed, and every baseline would change at once.
- **Judge an unstable story on its whole image.** A spinner would ask for review in every build,
  which is what `unstable` exists to prevent (ADR 0030).
