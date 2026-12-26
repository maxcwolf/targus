import type { ReactElement, ReactNode } from 'react';

import './EmptyState.css';

/** What a list shows when it has nothing in it: why, and in `children` what to do about it. */
export function EmptyState(props: {
  readonly title: string;
  readonly children?: ReactNode;
}): ReactElement {
  return (
    <div className="empty-state">
      <p className="empty-state-title">{props.title}</p>
      {props.children}
    </div>
  );
}
