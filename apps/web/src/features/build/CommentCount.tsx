import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { CommentIcon } from '../../components/icons.tsx';
import { type CountedSnapshot, countsLabel, hasUnresolvedComments } from '../comments/index.ts';
import type { SnapshotFilter } from './filters.ts';
import './CommentCount.css';

/** How many comments a snapshot in a list has, as a link to them; nothing when it has none. */
export function CommentCount(props: {
  readonly snapshot: CountedSnapshot;
  /** The filter of the list, which stays on. */
  readonly filter: SnapshotFilter;
  /** What the story is called, for who hears the link on its own. */
  readonly name: string;
}): ReactElement | null {
  const { id, buildId, commentCounts } = props.snapshot;
  if (!commentCounts) return null;
  const label = countsLabel(commentCounts);
  return (
    <Link
      to="/builds/$buildId/snapshots/$snapshotId"
      params={{ buildId, snapshotId: id }}
      search={{ filter: props.filter, comments: 'open' }}
      className={
        hasUnresolvedComments(props.snapshot) ? 'comment-count unresolved' : 'comment-count'
      }
      title={label}
      aria-label={`${label} on ${props.name}`}
    >
      <CommentIcon /> {commentCounts.comments}
    </Link>
  );
}
