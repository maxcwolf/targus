import type { ReactElement } from 'react';

import { plural } from '../../components/format.ts';
import type { Skipped } from './decisions.ts';

const done: Record<Skipped['decision'], string> = {
  approve: 'approved',
  deny: 'denied',
  undo: 'undone',
};

/** After a decision on several changes: the ones another review decided first, which it left alone. */
export function SkippedNote({ decision, count }: Skipped): ReactElement | null {
  if (count === 0) return null;
  return (
    <span role="status" className="muted">
      {plural(count, 'change')} not {done[decision]}: another review decided{' '}
      {count === 1 ? 'it' : 'them'} first
    </span>
  );
}
