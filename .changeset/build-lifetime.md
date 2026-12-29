---
'@targus/core': minor
---

`Build` has `prunedAt`: when the server deleted the unchanged stories of an old build (ADR 0060).
`canBeBaseline` is false for such a build. The `ImageStore` port has `delete`.
