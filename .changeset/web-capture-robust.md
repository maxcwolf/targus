---
'@targus/cli': minor
'@targus/core': minor
'@targus/react-native': minor
---

Web captures are several times faster, survive any one story, and show all of it (ADR 0054).

`@targus/cli`: stories are captured several at a time (`--concurrency`), each in a page that shares
nothing with the others, so a story that hangs or stores something costs only itself. A capture
includes dialogs and menus in a portal: **a story whose dialog or fixed element was cut off changes
once.** It waits for lazy images and for the network to be quiet, and an image that never arrives,
or an error thrown after the first render, is now an error. Skipped stories need not render, and a
story with modes renders only in its modes. `isChromatic()` is true. Two runs of the same Storybook
are identical byte for byte. File names keep letters of any alphabet and are cut when too long, and
the `targus compare` report shows the images of modes with spaces in their names.

`@targus/core`: `parseCaptureParameters` takes each parameter from `parameters.targus` when it is
set there, else from `parameters.chromatic`; before, any `parameters.targus` turned the latter off.
Modes take named viewports, a viewport with only a width or a height, and globals of any JSON value
(`GlobalValue`), so `CaptureMode.globals` and `ModeViewport.width` have wider types.
`parameters.chromatic.viewports` and `ignoreSelectors` are read, and `unsupportedChromaticKeys`
names the rest.

`@targus/react-native`: the `modes` type of `TargusParameters` takes the same viewports and globals.
