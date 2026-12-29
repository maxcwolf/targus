// The public face of features/comments: other features and app/ import from here only
// (.dependency-cruiser.cjs `web-features-through-index`, ADR 0019).
export { CommentsPanel } from './CommentsPanel.tsx';
export { CommentsToggle, takeFocusFromComments } from './CommentsToggle.tsx';
export {
  type CommentCounts,
  type CountedSnapshot,
  countsLabel,
  hasUnresolvedComments,
  useCommentCounts,
  withCommentCounts,
} from './counts.ts';
export { isReasonStored } from './store-change.ts';
export { UnsavedComments } from './UnsavedComments.tsx';
export { hasUnsentComment } from './unsent.ts';
