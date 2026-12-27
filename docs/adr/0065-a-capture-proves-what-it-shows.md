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

**Another text size mounts the story anew.** A story that is mounted keeps measurements of the size before
(ADR 0042). `withTargus` gives it a new key when the font scale changes, says so (`targus/remounting`), and
the story reports again once its images are there. The CLI waits for that and then asks for its play
function (`forceRemount` with `keepsMount`). A second mount right after the first would lose a `Modal`. A story
that has opened a native dialog would open a second one, so the app is started again in the new
settings instead.

**A Modal does not hide a new appearance.** While a full-screen `Modal` covers the app, iOS tells it of no
change. So when the app has not followed, the CLI has the story mounted anew once (`forceRemount`, which
now also replaces what React has mounted): the Modal goes for a moment, and the app hears of it. Only if
that does not help is the app one that keeps its appearance. Storybook takes its own render down for
`forceRemount`: selected again, the story is rendered once more without a `storyUnchanged`, while React keeps
it mounted. So the CLI goes by what the story last reported, for its play function too. If it has followed before in this run, the
story is to blame, and the variant is an error.

**An appearance that a story sets ends with it.** `Appearance.setColorScheme` changes the whole app for good.
`withTargus` puts back what the app itself had set before its first story, or nothing, when Storybook starts
another story, or the same one anew or in other globals. The CLI waits for the app to be back before it
takes the next picture.

- It does so in Storybook's `loading` phase, before the `beforeEach` of the next story, which may set one too.
  Nothing is put back when the story on screen is selected again, as the one that the app opens by itself
  always is: Storybook does nothing then, and the story would not set it again.
- For another text size it puts back what was set when the story was mounted, since Storybook does not call
  `beforeEach` again.
- A story may restore the appearance in the clean-up of an effect. React runs that while it mounts the next
  story, so `withTargus` renders a component before the story and one after it, whose effects drop what the
  clean-up has set and keep what the new story has.
- A decorator outside `withTargus` stays mounted when the story is mounted anew, so React does not run its
  effects again. What it sets as it mounts, or as its effects run again, is kept for as long as the story is
  on screen. React runs effects from the inside out, so an effect right around the story tells them
  apart: what is set after it, before React is done, is of a decorator outside. So is what is set after the
  `rendering` phase of a story until that is mounted, by a decorator that shows nothing until it has loaded
  something. The CLI takes an own appearance for gone when a story starts anew, so the app then says again
  that there is one.
- Storybook says that a story is rendered before React is done with it, so the `loading` phase of the next one
  can come before the effects of this one. From then on, those of the story and of the decorators around it
  set nothing. Otherwise the next story would be dark in some runs and light in others. When Storybook comes
  back to the story before it has rendered the next one, that ends, and what was set is put back: React may
  have kept the story mounted, and does not run its effects again then.

A story that sets the appearance keeps it in every variant, and `withTargus` says so (`ownAppearance`), so
nothing waits for it to follow. The capture ends with a warning that names the snapshots which are not in the
appearance they are named after for that reason. Nor does a change that a story has made, or that ends with
it, count as proof that the app follows the device: one that is fixed to light mode would have it too.

**A fade is waited for.** iOS fades an app from one appearance into the other. The last of that is too faint to
tell two screenshots apart, and differs from run to run, so the CLI waits 500 ms from the moment the app has
said that it changed.

**A story is taken down before the device is put back** (`targus/takeDown`). Else it would be mounted, and
played, once more for nothing, and iOS leaves the whole screen black when a Modal goes that is still
sliding in.

**Missing images are named.** A story still waits 5 s at most for its remote images (ADR 0062), but it now
says how many failed or were not there by then, and the capture ends with a warning that names the
stories. It does not fail them: an image that cannot load may be what a story is about.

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

**The app is in front before the first picture.** An app can draw its first story while the simulator still
shows the home screen: on a busy machine, iOS starts the app's JavaScript before it has brought the app to
the front. That gave stable pictures of the home screen under the names of the first stories. With
`targus/ready`, `withTargus` says that it will tell when the app is in front, and sends `targus/inFront` once React
Native's `AppState` is `active`. The CLI waits for that after every start of the app, also in the middle of a
run, for up to `--connect-timeout`; then the run ends with an error that says so. It asks again before a
story counts as shown, since `targus/ready` comes late when a decorator outside `withTargus` has to load
something first. An app that is in front already, as nearly always, says it within milliseconds. An older
`withTargus` promises nothing, and is not waited for.

**A setting that cannot be read is not changed.** `simctl` is asked twice, then the capture stops with
the reason. "Does not exist", which `defaults` says of a key that was never set, is an answer.

## Consequences

### Positive

- An image at a text size or in an appearance is one the app drew in it, however slow the story.
- One bad story costs its own snapshot. The others are reviewed, and the check still fails on the
  error.

### Negative

- A play function runs once for each text size.
- A dialog costs a launch for each text size.
- What the app sets with `Appearance.setColorScheme` after its first story is there counts as that story's.
  On Android `withTargus` does not see what the app sets before the CLI has told it of the capture, so
  there the first story that sets another one ends the app's own.
- What a decorator outside `withTargus` sets once the story is there, as after loading a choice of the user,
  counts as the story's, and is lost when the story is mounted anew. The guide has such a decorator stand
  before `withTargus`.
- One that sets dark in a dark theme, and does nothing in a light one, leaves the light mode after a dark one
  dark, as Storybook does without targus. An effect that sets nothing looks the same as one that did not run.
- What a story sets in an effect after a state change in a layout effect counts as set from outside, since React
  runs both in one go, and lasts as long as the story.
- A story in a full-screen Modal takes about two seconds more for the other appearance, five the first time.
- A story that crashes costs two launches of the app, one that opens a dialog up to two.
- A story that crashes the app only now and then passes when its second try works. The log has a line
  for it.
- `withTargus` reads `__rctDeviceEventEmitter`, which is React Native's own and not public. Where it is
  missing, the app counts as one that cannot tell.
- A story that the app opens by itself when it starts is on screen before the first selection. What that
  one leaves behind late can still be blamed on the first story after a start.
- iOS calls an app active a moment before the launch screen is gone. The wait before the first picture, and
  the three that have to agree, cover that; a simulator whose SpringBoard hangs for more than a second just
  then would still give a picture of the launch screen.
- An app without `withTargus`, or with an older one, can still be captured before it is in front.
- The app says once that it is in front, and does not take it back. A system prompt that opens after that, as
  for a permission asked for in an effect, lies over the stories and is not noticed.

## Alternatives considered

- **Compare the first picture with one of the home screen.** Widgets, the clock and the launch animation
  change it, and it says nothing of a system prompt.
- **Wait longer after each change.** No wait is long enough for every story, and every story pays.
- **Compare with the image before the change.** A story that has no text looks the same at every size.
- **Start the app again for each setting, as on Android.** Always right, and it costs seconds for each
  setting, while the app follows on iOS.
- **Always reset the appearance to `unspecified`.** It would undo what an app sets for itself in `preview.tsx`.
- **Read `UIUserInterfaceStyle` from the app's `Info.plist`.** An app can also fix its appearance with
  `Appearance.setColorScheme`, which the report covers and the file does not.
- **Publish what was captured before a crash, and stop there.** The rest would have no result, on
  every run until someone finds the story.
