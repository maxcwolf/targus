# 0071. A tall story is laid out on a taller surface

## Status

accepted

## Date

2026-12-26

## Context

A device capture was one screenshot, so everything below the fold was missing, and nothing said so.
In the demo app 1 of 77 stories was cut at the default text size, and 21 of 92 at `ax5`.

What a run on real simulators showed (iOS 18.3 and 26.2, iPhone 16, iPhone SE and iPad mini):

- `nativeFabricUIManager.setNativeProps` changes the height and the place of Storybook's story
  container from JavaScript, with no native code, and Fabric keeps that over re-renders.
  `nativeFabricUIManager.measure` answers at once where any native view is.
- A list on a taller surface renders all of its rows. Scrolling and joining does not work as well: it
  repeats sticky headers and bars, handles one scroller at a time, and a plain tall view does not scroll.
- An iPhone app on an iPad runs in a window of 375 by 667 points. Tiles joined by the size of the
  screen gave a garbled image, and nothing noticed.

## Decision

**The app measures, the CLI decides.** `withTargus` answers `targus/surface`: it gives the outer story
container a least height and moves it up, waits for two frames, and says how large the window and the
container are, how tall each list is and its content, and how far other content goes past the edges. It
does nothing until it is asked, and puts the container back when another story mounts. What a list is
inset by (`contentInset`, a content container that starts lower) counts as its content. A `position:
absolute` view, what an `overflow: hidden` view cuts off, and what waits left or right of the screen do
not count as hidden: they are decoration, or closed. A sheet or a toast that waits above or below the
screen is made invisible while the story is taller, or it would lie over it.

**The height** is the smallest whole number of points at which the story shows no less than it does at
the limit (`fitHeight`). What is not shown even there cannot be helped. This does not depend on the way
to it, so it is the same on each run, and it needs no special case for lists with a fixed height,
stacked lists or percentages. The images of the rows that only show there are waited for, and the story
is measured once more: when it then needs more, the attempt does not count. Of a list it compares how
much is *shown*, not how much is hidden: a virtual list renders ahead by some screens, so a taller one
hides more.

**The limit** is 16,384 pixels, and 16,777,216 pixels in all: 5.5 screens of an iPhone 16. A browser
holds 64 MB for such an image, and the viewer shows two and a diff.

**The picture** is joined from screenshots of the real screen, each moved by a screen less its edges
(80 pt at the top and at the bottom, where the system draws). Neighbours share 16 pt, which have to
look the same, or the tile is taken again, twice at most. A joined image is taken twice, and the story
measured again: when the two differ, a seam does not agree or the layout has changed, the attempt is
not stable. An image that cannot be vouched for is `unstable` and never a baseline. A story whose seams
did not agree in two attempts looks different wherever it is, and is captured as the screen shows it. A
story that fits is measured again after its screenshots too: content that came late is below the fold,
and nothing in the picture says so.

An app that does not answer is asked to put the story back. When it does not answer that either, it
hangs, and is started again as for any other story ([ADR
0065](0065-a-capture-proves-what-it-shows.md)): a picture of the middle of a story never passes for one
of its start.

**The window has to be the screen**, and the container has to reach its edges. Otherwise the story
keeps to the screen, and the run says why once, or beside the story when it is about that one. So it
does with an older `withTargus`, on the old architecture, or with `storyViewWrapper: false`. When it is about
the whole app, nobody knows which stories are cut, so no story can be marked. The reason is then
`notMeasured` on the manifest and the build: `targus capture` and `targus run` repeat it at their end,
and the build page shows it as one notice. A line above each picture of such a build, in the review and in
the library, says that its end is cut off if the story is taller than the screen.

**What is not in the picture is said**: `clipped` on the result, the snapshot and the manifest is `{
reason, hidden }`, in points, or CSS pixels on the web. `limit` is a story that is too tall, `modal`
one with a native `Modal` open, which is always as large as the window and would be in every tile,
`inner` something with a fixed height that scrolls, and `screen` a story that could only be captured as
the screen shows it. A web capture reports `inner` too. It never changes a state, a review or the
check. A build that leaves a story out says it of the baseline it shows. The build page marks all but
`inner`: a list with a fixed height looks the same on a real phone, and a mark on every build teaches
people to ignore it.

**The viewer** fits an image more than three times as tall as wide to its width, and opens it at its
first change when that is further down: the top looks the same on both sides, as if nothing had
changed. It does not move once the reviewer has scrolled or zoomed. A change taller than the frame is
shown from its top.

`parameters.targus.fullHeight: false` keeps a story to the screen, and is the one setting.
`parameters.chromatic.cropToViewport` stands in for it on a device.

**Images are up to 25 MB**, as the files of a Storybook are, since two screens of photographs already
pass 10 MB. `ImageStore.get` answers a stream, so the server does not hold them. A joined image over
the limit is replaced by the screen.

This amends [ADR 0006](0006-ios-only-full-screen-capture-for-v1.md) (one screen for each story), [ADR
0022](0022-story-parameters-reported-by-the-decorator.md) (the report says `surface`) and [ADR
0062](0062-a-device-capture-holds-the-simulator-still.md) (three screenshots).

## Consequences

### Positive

- Everything a story shows is reviewed, and what cannot be is named.
- Two runs of 113 awkward stories on iOS 18.3 gave the same bytes, but for the two that animate
  without an end, which are `unstable`. An earlier version did so for 46 demo stories at two text
  sizes. On iOS 26.2 one of 42 images differed, in the home indicator, which the diff leaves out.
- A story that fits costs two more questions to the app, 20 to 35 ms each.

### Negative

- A story that was cut is `changed` once.
- A tall story costs 1 to 6 s more: finding the height, then two passes of up to 7 screenshots, or 17
  on an iPhone SE.
- It reads React's tree and `nativeFabricUIManager`, which are not public. When they change, stories
  are cut again, and the run says so.
- Text inputs of a tall story are blurred, so a focus ring is not captured and `onBlur` runs.
- What is placed on the screen, such as an open sheet, a dialog or a button that floats, is placed on
  the whole page, and a part whose height is a share of the screen grows with it. On a real phone
  nobody sees them so. `fullHeight: false` is the way out.
- A web view, a map, a multi-line input and a horizontal list show what they show, and nobody is told.
- Content that comes more than a second or so after the story is not waited for, as on any capture.
- `hidden` is what the story had rendered by then. For a virtual list it can differ between runs.
- `ImageStore.get` answers a stream, which an adapter written elsewhere has to follow.
- React Native draws the text of a component that renders again after the text size changed in its old
  box. A story that is captured at several text sizes and renders again by itself shows that, and
  so does a virtual list of hundreds of rows, which renders again as it grows.

## Alternatives considered

- **Scroll and join the pictures.** See the context. The same access to internals, and as many
  screenshots.
- **One image for each screen.** A story would be several reviews, and one more row would move every
  image after it.
- **A larger simulator, or a scaled one.** None is tall enough, and the width or the pixels would be
  wrong.
- **A native snapshot of the view.** Every user would need a native dependency and a new app build.
- **Expand lists with a fixed height, too.** That changes the layout under test.
- **A setting for the limit.** Nobody has asked for one.
