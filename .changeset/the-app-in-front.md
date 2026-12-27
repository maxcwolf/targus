---
'@targus/core': patch
'@targus/cli': patch
'@targus/react-native': patch
---

The first pictures after a start of the app no longer show the iOS home screen on a busy machine: the CLI
waits until `withTargus` says that the app is in front, and an app that never gets there ends the run with
an error. A story that Storybook comes back to before it has rendered another one keeps the appearance it
sets.
