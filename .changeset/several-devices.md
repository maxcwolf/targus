---
'@targus/cli': minor
'@targus/core': minor
---

Capture several devices in one run. List them in `platforms.ios.devices`, such as an iPhone and an
iPad: each gets a build, baselines and a check of its own, and one that fails does not stop the others.
`--device "iPhone 16"` takes the place of creating a simulator and passing its UDID: targus finds or
creates one, on the iOS version the baseline was captured on. `--simulators 2` captures two at once.
`targus capture` captures them all too, each into a directory of its own in `--out`, and replaces what
was there. An app on another simulator, or a program of the Mac, is no longer taken for the app being
captured. When a run fails before it has a build, its check now fails too, in place of waiting for ever.
An iPad story that draws only near the top of the screen is no longer called blank.
