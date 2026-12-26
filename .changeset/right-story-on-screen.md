---
'@targus/cli': minor
'@targus/react-native': minor
'@targus/core': minor
---

A native capture never saves an image under the wrong story (ADR 0057). The CLI waits until the
app has opened its own first story, then for each selected story to report that it is on screen,
however slow it is, and asks again after the screenshots. An app that switched to another story by
itself has the story selected again. Before this, `--filter` and stories slower than a second
could be saved with another story's picture.

Stories that throw after they have rendered (in an effect, at a content size), in a loader or in a
decorator outside `withTargus` are recorded as errors with their message. `skip` now also works
for a story that throws, and `parameters.chromatic` is read on a device as it is on the web. A play
function that outlives its story no longer fails the next one, and an app stuck in an endless loop
ends the run.

Put `withTargus` last in `decorators`, so that it also reports what your other decorators throw.

`@targus/react-native` exports `isTargus()`: whether a capture launched the app. `@targus/core`:
`StorybookChannel` gains the optional `shownStory` and `decorated`, and `StoryParametersPayload`
the optional `chromatic`.
