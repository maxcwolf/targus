---
'@targus/cli': patch
'@targus/core': minor
---

The counts that `targus run` prints and writes to `--json` are the server's, so they agree with the check and
the review page: quarantined stories have a line of their own, the other variants of a story that failed are
`skipped` and not `removed`, and a story that `--filter` left out counts as what it still waits for. The
response of `POST /api/builds/:id/results` has them as `counts`; a CLI on an older server counts by itself.
