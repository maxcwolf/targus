# 0065. A device capture proves what it shows, and one story does not end it

## Status

accepted

## Date

2026-12-26

## Context

An audit of the device capture (2026-12-26, a probe app on iOS 26.0) found images saved under a name
they did not deserve, and captures that one story ended:

- A story was photographed a fixed time after the simulator's text size or appearance had changed. One
  that takes 2.5 s to draw gave a "large text" image of the small text, stable and without an error.
- An alert opened by a timer 2 s after its story lay over the story that was photographed by then.
- A story that threw at one text size kept its error boundary, and so its error, in every later one.
- A crash, or an endless loop, in story 90 of 100 threw the other 99 away, and the next run would do the
  same.
- An app that is fixed to light mode gave a "dark" snapshot that was the light one, without a word.
- Ctrl-C while a setting was being read left the simulator changed: the read failed, which was taken
  for "it was never set".

React Native tells an app of a new text size and appearance with events that arrive after `simctl` has
returned, in either order, and React draws the story some time after that.

## Decision

**The app says what it has drawn.** During a capture `withTargus` renders a component after the
story that listens for the same two events, and reports the appearance and the font scale
(`targus/settings`) from an effect. React runs that once the story has been drawn in them. After it
changes a setting, the CLI waits for a report with the values it wants, for up to `--render-timeout`,
which is then the story's error. An app that keeps its own appearance or text size never sends one.
The CLI sees that it is idle by a ping, says so once in a warning, and does not wait again. Nor can an app with
an older `withTargus` tell: it gets the time of one ping, as before.

**A new start for a story that failed.** When the story on screen has failed, selecting it again would
do nothing, so it is mounted anew (`forceRemount`), and the error boundary of `withTargus` forgets its
error then.

**A story that ends the app is an error, not the end.** When the app exits, closes its connection or
stops responding while a story is on screen, the CLI starts it again and captures the story once
more. If it does the same in a new app, that story is recorded as an error with the reason, the app
is started again and the capture goes on. Three stories in a row that end the app stop the run, since
then it is not the stories. So does an app that does not start, before the first story or later.

**A dialog belongs to a story only in a new app.** When a native dialog appears during a story that was
not the first since the app started, an earlier story may have opened it. The app is started again and the
story captured again; what appears then is its own.

**A setting that cannot be read is not changed.** `simctl` is asked twice, then the capture stops with
the reason. "Does not exist", which `defaults` says of a key that was never set, is an answer.

## Consequences

### Positive

- An image at a text size or in an appearance is one the app drew in it, however slow the story.
- One bad story costs its own snapshot. The others are reviewed, and the check still fails on the
  error.

### Negative

- A story that crashes costs two launches of the app, one that opens a dialog up to two.
- A story that crashes the app only now and then passes when its second try works. The log has a line
  for it.
- `withTargus` reads `__rctDeviceEventEmitter`, which is React Native's own and not public. Where it is
  missing, the app counts as one that cannot tell.
- A story that the app opens by itself when it starts is on screen before the first selection. What that
  one leaves behind late can still be blamed on the first story after a start.

## Alternatives considered

- **Wait longer after each change.** No wait is long enough for every story, and every story pays.
- **Compare with the image before the change.** A story that has no text looks the same at every size.
- **Read `UIUserInterfaceStyle` from the app's `Info.plist`.** An app can also fix its appearance with
  `Appearance.setColorScheme`, which the report covers and the file does not.
- **Publish what was captured before a crash, and stop there.** The rest would have no result, on
  every run until someone finds the story.
