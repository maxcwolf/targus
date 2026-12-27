---
'@targus/cli': patch
---

A command goes on, cleans up and keeps its exit code when the reader of its output goes away, as with
`targus run | head`. It crashed with `write EPIPE` and left the simulator as the capture had set it.
