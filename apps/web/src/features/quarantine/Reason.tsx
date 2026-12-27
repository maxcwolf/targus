import type { Quarantine } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { LinkedText } from '../../components/LinkedText.tsx';
import './quarantine.css';

/** Why the story was quarantined, often with the address of the issue. */
export function Reason({ reason }: Pick<Quarantine, 'reason'>): ReactElement {
  return (
    <p className="quarantine-reason">
      <LinkedText text={reason} />
    </p>
  );
}
