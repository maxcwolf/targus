---
'@targus/cli': patch
---

The GitHub workflow that `targus init` writes uses the current versions of GitHub's actions. Its jobs also
run in a merge queue or when started by hand, if you add those triggers: only a pull request from a fork,
which gets no token, is left out.
