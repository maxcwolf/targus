---
'@targus/core': minor
---

`ReviewDecision` gains `undo`, which makes a story unreviewed again, and `ReviewRequest` an optional
`reason` for a denial. `ReviewSnapshotsRequest` gains `onlyPending`, to leave alone what another review
decided, and `ReviewSnapshotsResponse` `skippedCount`. `GetBuildResponse` gains `checkOutdated`. A
`StoryHistoryEntry` names in `repeatedIn` the earlier builds of the same pull request that say the
same, and the history has a `cursor`. New contracts for comments: `Comment`, `CommentThread` and the
requests and responses of the comment routes.
