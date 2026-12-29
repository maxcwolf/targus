---
'@targus/core': minor
'@targus/cli': minor
---

A run with `--filter` or `--limit` no longer turns the check green when it leaves out a story that waits
for a review or was denied: the story goes on waiting in the new build. A `Snapshot` like that has its
`skipReason` set though its `state` is `changed`, `new` or `error`.

`targus run` looks for a baseline among the last 2,000 commits of the default branch, not 100. It sends the
ones after the first 100 in `CreateBuildRequest.olderAncestors`, which an older server does not read.

`Snapshot.confirmRemoval` marks a removal that is up to a reviewer because the build lost most of its
stories. It stays set once decided, so that the decision can be changed.
