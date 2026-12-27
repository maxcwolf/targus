---
'@targus/cli': patch
---

On your own computer `targus run` warns when files are not committed, since the build is published for the
last commit and sets its check, and when that commit does not look pushed, since GitHub refuses a check on a
commit it does not have. It repeats these warnings, and the one about an app or a Storybook that was not built
again after a change, in its last lines.
