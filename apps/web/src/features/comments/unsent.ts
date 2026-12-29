import { readDraft } from '../../components/drafts.ts';
import { draftKeys } from './changes.ts';

/** Whether a comment on the snapshot was written and not sent, leaving aside what has just been. */
export function hasUnsentComment(snapshotId: string, justSent?: string): boolean {
  const text = (readDraft(draftKeys.open(snapshotId)) ?? '').trim();
  return text !== '' && text !== justSent;
}
