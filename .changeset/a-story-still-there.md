---
'@targus/cli': patch
---

`--appearance dark` with an app that only has a light mode no longer fails the first story with "never mounted
inside withTargus". Nor does a first story whose play function was run again for another text size or on Android.
