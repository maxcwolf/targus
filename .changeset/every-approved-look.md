---
'@targus/core': minor
'@targus/cli': minor
---

A capture with a few pixels of noise is compared with every image approved in its baseline's place, not
only the last one. A new story that was approved on a phone and on a tablet, or a story that two pull
requests change, no longer waits for the same review again.

Core: `CreateBuildResponse.approvedImages` can have several images of one story, oldest approval first,
and `Snapshot.matchedApprovalHash` is the one a capture passed as. `approvedImagesFrom` replaces
`approvedImageFrom`.
