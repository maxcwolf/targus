---
'@targus/core': minor
'@targus/cli': minor
'@targus/react-native': minor
---

A device capture shows what its name says, and one story does not end it (ADR 0065):

- After a change of the text size or the appearance, `targus` waits until the app says that it has drawn
  the story in it. A slow story no longer gives a "large text" image of the small text. Update
  `@targus/react-native` with the CLI for this.
- A story that crashes the app, or hangs it, is captured once more in a new app, and is an error if it does
  so again. The other stories are captured. Three in a row stop the run.
- A native dialog that an earlier story opened late is no longer captured over a later story.
- A story that threw at one text size gets a new start in the next one.
- An app that stays in light mode gets a warning when a story asks for dark.
- A simulator setting that cannot be read is left alone, so Ctrl-C never leaves the simulator changed.
