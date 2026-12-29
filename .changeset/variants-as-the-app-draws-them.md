---
'@targus/core': minor
'@targus/cli': minor
'@targus/react-native': minor
---

A picture in another setting is the one a user would see (ADR 0042, ADR 0065). **Some pictures change
once**: at another text size, those of stories that lay themselves out by it, and the dark ones that
are taken after them; and the dark ones of stories with a full-screen `Modal`. Update
`@targus/react-native` with the CLI for this.

- The story is mounted anew for another text size, and its play function runs again. Before, text could
  be cut off, or its box keep the height of the size before.
- A story in a full-screen `Modal` is captured in dark mode. Before, `@dark` was the light picture, with a
  warning that the app does not follow the system. When a story still keeps the app from following,
  that variant is an error.
- What a story sets with `Appearance.setColorScheme` ends with the story, and no longer makes the ones after
  it dark, also when the story restores it in a clean-up. What the app sets when it starts stays. A capture
  names the dark snapshots that show light mode because the story or a decorator sets it, and the other way.
- After a change between light and dark mode the capture waits 500 ms more, for the fade of iOS to end.
- A native dialog is not opened twice at another text size: the app is started again for it.
- A capture names the stories whose remote images failed to load, or took longer than 5 seconds.
- `StorybookChannel.followSettings` answers `drawn`, `late` or `kept` in place of a boolean, and the port gains
  the optional `takeDownStory`, `missingImages` and `ownAppearance`.
