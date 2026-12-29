---
'@targus/cli': patch
---

A CLI and a targus server that are too far apart say so, and that the older one has to be upgraded. The
server tells a CLI from before this release to upgrade, instead of opening a build it cannot finish. Raise
every pinned `@targus/cli` together with the deploy of the server.
