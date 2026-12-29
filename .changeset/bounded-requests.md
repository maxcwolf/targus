---
'@targus/core': minor
'@targus/cli': minor
---

A build may name at most 8,000 stories, and the strings of the contracts have limits. The CLI cuts the
error text of a story that failed to render to 4,000 characters, or less when the results of the run
would be larger than the 5 MB the server takes, so a long one no longer keeps the whole build from being
stored. Core exports `shortened`, `maxStoryErrorLength` and `maxResultsBytes` for it.
