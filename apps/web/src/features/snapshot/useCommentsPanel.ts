import { useNavigate } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import { useEffect, useRef } from 'react';

import { useHotkeys } from '../../components/useHotkeys.ts';
import { useFeature } from '../auth/index.ts';
import type { SnapshotFilter } from '../build/index.ts';
import { takeFocusFromComments } from '../comments/index.ts';
import { usePerSnapshot } from './usePerSnapshot.ts';

export interface CommentsPanelState {
  readonly open: boolean;
  readonly toggle: () => void;
  readonly close: () => void;
  /** Goes up each time the reviewer asks to write; zero again on the next snapshot. */
  readonly writeRequest: number;
  /** Whether the reviewer has just asked to write, and the box is not there yet. */
  readonly isOpening: () => boolean;
}

/**
 * Whether the comments are shown, which is in the address: it stays as the reviewer moves on, and a
 * copied link shows them too. `m` opens them with the box for a new one in focus. Null while comments
 * are off.
 */
export function useCommentsPanel(input: {
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter;
  readonly open: boolean;
}): CommentsPanelState | null {
  const { snapshot, filter, open } = input;
  const enabled = useFeature('comments');
  const navigate = useNavigate();
  const [writeRequest, setWriteRequest] = usePerSnapshot(snapshot.id, 0);
  const isOpening = useRef(false);
  useEffect(() => {
    // Once the box is there it has taken focus (CommentsPanel); on another snapshot nobody asked.
    if (open || writeRequest === 0) isOpening.current = false;
  }, [open, writeRequest]);
  const show = (comments: 'open' | undefined): void => {
    if (comments === undefined) setWriteRequest(0);
    void navigate({
      to: '/builds/$buildId/snapshots/$snapshotId',
      params: { buildId: snapshot.buildId, snapshotId: snapshot.id },
      search: { filter, comments },
      replace: true,
      resetScroll: false,
    });
  };
  const write = (): void => {
    isOpening.current = true;
    if (!open) show('open');
    setWriteRequest(writeRequest + 1);
  };
  useHotkeys(enabled ? { m: write } : {});
  if (!enabled) return null;
  return {
    open,
    toggle: () => {
      show(open ? undefined : 'open');
    },
    close: () => {
      takeFocusFromComments();
      show(undefined);
    },
    writeRequest,
    isOpening: () => isOpening.current,
  };
}
