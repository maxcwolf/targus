---
'@targus/core': minor
'@targus/cli': minor
---

Baselines are decided story by story (ADR 0056):

- A build that is not signed off can be the baseline. A story that failed, was denied or still waits
  keeps the image accepted before, and no longer holds the others back.
- An `unchanged` story keeps its baseline image, not its new capture, so small differences do not add
  up.
- The first build of the default branch is the baseline, without a review.
- A build that lost more than 5 stories, and more than half of them, waits for a reviewer.
- `targus run` names the stories it skipped, which keep their baseline. They are no longer stored as
  removed.
- `targus run` also compares a changed capture with the image last approved in the baseline's place.
  When the two look the same, nobody has to approve it again.
- Baselines, the library and the check are per platform and `target`: `targus/ios (dark)`. `targus run`
  has `--target` and a `target` key in the config file for it, and gives a dark capture the target
  `dark`. If you captured in dark only, name the new check in your branch protection.

Core: `SubmitResultsRequest.skipped`, `StoryResult.matchedApprovalHash`,
`CreateBuildResponse.approvedImages`, `counts.quarantined`, and `target` and `targets` in the library
contract. All have defaults, so an older CLI and server still understand each other. New are
`canBeBaseline`, `isMassRemoval`, `isReviewable`, `removedImageHash` and `sumTallies`.

Breaking for users of core: `resolveBaseline` takes a scope (`{ platform, target }`) in place of the
platform, and candidates with `target`, `baselineBuildId`, `abandonedAt`, `partial` and `tally`;
`checkRunName` takes `{ platform, target }`; and `BuildRepository.findBaselineForShas`, which takes the
scope too, replaces `findLatestSuccessfulForShas`. `acceptedImageHash` answers with the baseline for an
`unchanged` story and for a removal that was not confirmed.
