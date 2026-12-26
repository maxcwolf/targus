import type { ReactElement } from 'react';

import './StepNav.css';

export interface StepNavProps {
  readonly label: string;
  /** Where in the list: "3 of 12". */
  readonly position: string;
  readonly previous: ReactElement;
  readonly next: ReactElement;
}

/** Previous and next through a list, with the place in it between them. */
export function StepNav({ label, position, previous, next }: StepNavProps): ReactElement {
  return (
    <nav className="step-nav" aria-label={label}>
      {previous}
      <span className="position">{position}</span>
      {next}
    </nav>
  );
}
