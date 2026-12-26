---
'@targus/cli': minor
---

Add `targus publish`: publish the built web Storybook of a commit, which the review UI opens live
beside the captures (ADR 0052). It takes `--storybook <dir>`, else the directory in the targus
config, else `storybook-static`, uploads only the files the project has not sent before, prints the
page to open, and says so when the server has the `publishedStorybook` feature off. `targus run
--publish-storybook <dir>`, or `publish.storybook` in the targus config, does the same after the
builds, where a failure is a warning and never fails the run. `platforms` may be left out of a
targus config that only has `publish`.
