---
'@targus/cli': minor
---

A device capture shows all of a story, also what is below the fold: a story that is taller than the
screen, or a list with more rows than fit, is captured as one tall image. The end of the run names the
stories that still have content that is not in their picture, on the web too: a list with a fixed
height, a native `Modal`, a story that is too tall, or one that could not be laid out any taller. It needs this version of
`@targus/react-native`; with an older one the run says once that stories are cut.

Stories that were cut off until now are `changed` once. Set `parameters.targus.fullHeight: false` to
keep a story to the screen.
