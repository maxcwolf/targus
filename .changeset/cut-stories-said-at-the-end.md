---
'@targus/cli': patch
'@targus/core': patch
---

When the app cannot be measured, for example because it holds an older `@targus/react-native`, stories
that are taller than the screen are cut off. `targus capture` and `targus run` now repeat that warning, and
what to do about it, at their end, and the build page shows it as a notice.
