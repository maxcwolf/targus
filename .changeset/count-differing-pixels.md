---
'@targus/core': minor
'@targus/cli': minor
---

A story is `changed` when more than 20 of its pixels differ, or when its size did, instead of when
0.1% of the image does: a changed label on a full phone screen no longer passes as unchanged. The
first build after the upgrade can therefore show changes that used to be missed.

The server owns the number, so every story stored as changed has a diff image: a project can set its
own, `CreateBuildResponse.maxDiffPixels` sends it, and `SubmitResultsRequest.maxDiffPixels` repeats
it. `targus run` takes no flag for it. `targus compare`, which has no server, takes
`--max-diff-pixels <n>` in place of `--threshold`. Upgrade the CLI and the API together: each rejects
the other's previous version, and a build that is open during the upgrade has to be run again.

Core: `compareSnapshot` takes `diffPixels`, `sizeChanged` and `maxDiffPixels`; `defaultMaxDiffPixels`
replaces `defaultThreshold`; `StoryResult` has `sizeChanged`; `diffImages` takes `threshold`,
`includeAntiAliasing` and `ignoredRegions`.
