---
'@targus/cli': patch
---

On CircleCI a build of the project's default branch counts as one while a pull request is open from that
branch, such as one for a release: it becomes the baseline and its Storybook the library's. On GitLab a
merge request from a fork whose branch is called like the default branch does not count as one any more.
