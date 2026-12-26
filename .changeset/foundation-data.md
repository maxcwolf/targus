---
'@targus/core': minor
---

The contracts gain the fields the first release's features need (ADR 0050). Each is optional or has
a default, so an older CLI and server still understand them. `CreateBuildRequest` and `Build` carry
`target`, `runtime`, `ciUrl` and `cliVersion`, and `Build` also `partial`, `firstBuild` and
`abandonedAt`. `Snapshot` carries `blank`, `error` and `skipReason`, and, as `StoryResult` does, what
the diff measured: `diffPixels`, `diffThreshold`, `diffIncludeAntiAliasing` and `ignoredRegions`.

`SnapshotState` gains `skipped` (counted in `counts.skipped`), a story left out on purpose, which
keeps its baseline. A result with that state is refused for now.

`FeatureFlags` no longer fails on a flag it does not know or one that is missing, and there are two
new flags, `publishedStorybook` and `comments`, both off by default.
