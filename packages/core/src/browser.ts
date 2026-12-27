// `@targus/core/browser`: everything in @targus/core that runs in a browser, which is all of it
// except the PNG image code (`src/images/`). That code is built on pngjs, which needs
// Node's util, zlib and stream, so it is exported only from the root entry (index.ts). The web
// app imports this entry, never the root (ADR 0025, enforced by .dependency-cruiser.cjs).
export {
  baselineResolutionCases,
  type BaselineResolutionCase,
} from './baseline/baseline-resolution-cases.ts';
export {
  baselineShaOrder,
  canBeBaseline,
  resolveBaseline,
  type BaselineCandidate,
  type BuildScope,
} from './baseline/resolve-baseline.ts';
export {
  buildStatus,
  buildStatusFromTally,
  emptyTally,
  holdsBack,
  isCountedRight,
  isReviewable,
  isSetAside,
  needsReview,
  sumTallies,
  tallySnapshots,
  type BuildReviewStatus,
  type BuildStatusResult,
  type SnapshotOutcome,
  type SnapshotTally,
} from './build-status.ts';
export * from './contracts/index.ts';
export {
  defaultFeatureFlags,
  featureCatalog,
  FeatureFlags,
  featureNames,
  resolveFeatureFlags,
  type FeatureDefinition,
  type FeatureFlagsResult,
  type FeatureName,
} from './features.ts';
export { isTargusError, TargusError, targusErrorCodes, type TargusErrorCode } from './errors.ts';
export * from './notifications/index.ts';
export { checkRunName, displayPixelRatio, platformLabel, pullRequestUrl } from './platform.ts';
export * from './ports/index.ts';
export { acceptedImageHash } from './snapshots/accepted-image-hash.ts';
export {
  approvedImagesFrom,
  compareSnapshot,
  defaultMaxDiffPixels,
  isWithinDiffLimit,
  removedOutcome,
  type ApprovalPair,
  type CompareSnapshotInput,
  type MeasuredDiff,
} from './snapshots/compare-snapshot.ts';
export { carriesOver } from './snapshots/carries-over.ts';
export { isMassRemoval } from './snapshots/mass-removal.ts';
export {
  capturedStories,
  libraryStories,
  type AcceptedStory,
} from './snapshots/library-stories.ts';
export {
  flakyBranches,
  looksFlaky,
  storyFlakiness,
  type StoryCapture,
} from './snapshots/story-flakiness.ts';
export { pinnedDiff, type PinnedDiff } from './snapshots/pinned-diff.ts';
export { describeStory, type StoryDescription } from './stories/describe-story.ts';
export { displayValue, isTelejsonMark } from './stories/display-value.ts';
export { fromTelejson, resolveTelejson, telejsonUndefined } from './stories/telejson.ts';
export {
  compareModules,
  type ChangedModule,
  type ChangedPart,
  type ModulesComparison,
  type SharedChange,
} from './source-modules/compare-modules.ts';
