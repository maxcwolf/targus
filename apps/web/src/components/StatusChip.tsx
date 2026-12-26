import type { BuildStatus } from '@targus/core/browser';
import type { ReactElement } from 'react';
import './Badges.css';

const labels: Record<BuildStatus, string> = {
  pending: 'Pending review',
  accepted: 'Accepted',
  denied: 'Denied',
  passed: 'Passed',
  failed: 'Failed',
  in_progress: 'In progress',
};

/** A build's status, in its colour (`.tone-*` in Badges.css). */
export function StatusChip({ status }: { readonly status: BuildStatus }): ReactElement {
  return (
    <span
      role="status"
      aria-label="Build status"
      className={`pill tone-${status}`}
      data-status={status}
    >
      {labels[status]}
    </span>
  );
}
