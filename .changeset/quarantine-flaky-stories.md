---
'@targus/core': minor
'@targus/cli': minor
---

A flaky story can be quarantined in the review app, with a reason: it is still captured and shown, but
does not hold the check back, nor fail `targus run`. The JUnit report has it as skipped, and each
story of the JSON report says whether it is `quarantined`.

Core adds `Snapshot.quarantine`, the contracts `Quarantine`, `QuarantineRequest`, `QuarantineResponse`,
`QuarantinedStory`, `ListQuarantineResponse` and `StoryFlakiness`, and `holdsBack`, `isSetAside`,
`isCountedRight`, `storyFlakiness` and `looksFlaky`.
