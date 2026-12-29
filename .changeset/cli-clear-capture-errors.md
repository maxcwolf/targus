---
'@targus/cli': patch
---

Clearer errors before anything slow: a `--storybook` directory without a built Storybook, a
`--from-capture` directory without a manifest, a port above 65535, and what git said when it could not
read `HEAD`. `targus capture` warns when it captured no story, and its manifest records the simulator's
name and system.
