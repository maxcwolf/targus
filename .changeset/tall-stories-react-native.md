---
'@targus/react-native': minor
---

`withTargus` can lay a story out on a surface that is taller than the screen, so that the CLI captures
all of it. `parameters.targus.fullHeight: false` keeps a story to the screen. It needs React Native's new
architecture; without that, stories are captured as before.
