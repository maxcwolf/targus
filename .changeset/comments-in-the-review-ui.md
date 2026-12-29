---
'@targus/core': minor
---

New contracts `SnapshotCommentCounts` and `BuildCommentsResponse`, for `GET /api/builds/:id/comments`:
how many comments and unresolved threads each snapshot of a build has. The `comments` flag is on by
default. A reply opens a resolved thread again.
