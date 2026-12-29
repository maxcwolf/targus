---
'@targus/core': minor
---

Stories that are taller than the screen (ADR 0071). `StoryResult` and `Snapshot` have `clipped`: what the
picture does not show of the story, and why (`limit`, `modal`, `inner` or `screen`); null by default,
so an older CLI and server still understand each other. `isBlankScreen` takes the size of the screen
in the image of a taller story. `StorybookChannel` has two optional methods, `surface` and `clipped`, and the
capture parameters have `fullHeight`. New are `fitHeight`, `planTiles`, `joinTiles`, `decodePng` and
`maxImageBytes` (25 MB).

Breaking for users of core: `ImageStore.get` answers a `ReadableStream` in place of a `Uint8Array`.
