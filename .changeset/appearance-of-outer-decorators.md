---
'@targus/react-native': patch
---

An appearance that a decorator after `withTargus` sets in an effect stays for as long as the story is on
screen. It was lost at another text size and in another mode, so those pictures were light instead of dark.
So does that of one that shows nothing until it has loaded something. The story after it no longer gets that
appearance in some runs.
