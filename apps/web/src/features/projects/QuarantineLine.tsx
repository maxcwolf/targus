import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { useQuarantineList } from './useQuarantineList.ts';

/** "3 quarantined stories do not hold checks back", a link to them; nothing when there are none. */
export function QuarantineLine({ projectId }: { readonly projectId: string }): ReactElement | null {
  const count = useQuarantineList(projectId).data?.stories.length ?? 0;
  if (count === 0) return null;
  return (
    <p className="muted quarantine-line">
      <Link to="/projects/$projectId/quarantine" params={{ projectId }}>
        {count} quarantined {count === 1 ? 'story' : 'stories'}
      </Link>{' '}
      {count === 1 ? 'does' : 'do'} not hold checks back.
    </p>
  );
}
