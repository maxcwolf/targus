---
'@targus/core': minor
'@targus/cli': minor
---

A build may name at most 10,000 stories, and the strings of the contracts have limits. The CLI cuts the
error text of a story that failed to render to 4,000 characters, or less when thousands of stories failed, so a long one no longer keeps the
whole build from being stored. Core exports `shortened` and `maxStoryErrorLength` for it.
