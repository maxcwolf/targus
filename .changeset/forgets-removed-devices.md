---
'@targus/cli': patch
---

A run or a capture of several devices into an `--out` that was used before also forgets the capture of a
device that is no longer in the config, so that `--from-capture` does not publish it for another commit.
