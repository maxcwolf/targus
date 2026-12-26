import { Link } from '@tanstack/react-router';
import { looksFlaky, type Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { quarantineSectionId } from './QuarantineSection.tsx';
import { useFlakiness } from './useQuarantine.ts';

/** "Quarantined" or "Looks flaky" beside a snapshot's badges, leading to the section that says why. */
export function QuarantineMark({ snapshot }: { readonly snapshot: Snapshot }): ReactElement | null {
  const flakiness = useFlakiness(snapshot.id).data;
  const isFlaky = flakiness !== undefined && looksFlaky(flakiness);
  if (snapshot.quarantine === undefined && !isFlaky) return null;
  return (
    <Link to="." search hash={quarantineSectionId} replace className="pill quarantine-mark">
      {snapshot.quarantine === undefined ? 'Looks flaky' : 'Quarantined'}
    </Link>
  );
}
