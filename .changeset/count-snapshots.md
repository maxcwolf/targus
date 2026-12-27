---
'@targus/core': patch
'@targus/cli': patch
---

The check, `targus run`, the Slack messages and the build page all count snapshots, one for each variant
of a story: "First build: 120 snapshots are now the baseline". They called the same number stories. The
comment on a pull request says "nothing to review", as the check does, when the only changes are of
quarantined stories.
