---
'@targus/cli': minor
---

`targus run` stores what Storybook knows of each story with the build: the component's props, the
story's args, its description, its file in the repository and how its play function went. The review
UI shows it under a story's captures. It is best effort: when it cannot be read or stored, the run
says so and goes on. A play function that never ends is now named as the reason of the timeout.
