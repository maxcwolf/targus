---
'@targus/core': minor
'@targus/cli': minor
'@targus/react-native': minor
---

`parameters.targus` takes `diffThreshold` and `diffIncludeAntiAliasing`, with the meaning they have in
`parameters.chromatic`, which the web reads too. `modes: {}` means no modes, also when
`parameters.chromatic` has some, and a Chromatic parameter that `parameters.targus` replaces is not
validated; neither is what a disabled mode says.
