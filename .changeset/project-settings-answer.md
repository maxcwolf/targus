---
'@targus/core': minor
---

`GetProjectResponse` says what a project without a pixel limit of its own is judged with
(`defaultMaxDiffPixels`), and why the reviewer may not change the project (`readOnlyReason`, null
when they may, or when GitHub did not say). A project's default branch has to be a name a branch can
have (`BranchName`): `refs/heads/main` and names with spaces are refused.
