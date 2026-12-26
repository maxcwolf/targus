---
'@targus/cli': minor
---

The channel of a native capture listens on this machine only (`127.0.0.1` and `::1`), refuses web
pages of other sites, and fails when either address has the port taken. `--host` on
`targus capture` and `targus run` listens on another address instead. A second app that connects
is ignored with a warning, and a malformed frame no longer ends the run.

`targus capture` explains a wrong `--app` as `targus run` does, names the content size or mode in
progress and error lines, counts snapshots rather than stories, lists snapshots with identical
images, and warns when the app does not run `withTargus`.
