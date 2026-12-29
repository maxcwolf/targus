---
'@targus/core': minor
'@targus/cli': minor
---

The diff leaves out what is not the story. On iOS that is the home indicator, which the system draws
in a shade that depends on the previous screen. In a story that never settles it is the part that
keeps moving: a difference in the rest of the story is now `changed` and asks for review, where any
unstable story used to pass. An iOS capture in which the app drew nothing is reported as `blank`,
though the status bar and the home indicator are on it. Results list the rectangles that were left
out (`ignoredRegions`), and `StorybookChannel.ignoredRegions` lets a channel report more.
