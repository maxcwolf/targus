import type { ReactElement } from 'react';

import { Banner } from './Banner.tsx';
import { Button } from './Button.tsx';

export interface IncompleteNoticeProps {
  /** What may be missing from the list, such as "projects". */
  readonly what: string;
  readonly onRetry: () => void;
}

/** Above a list the server could not finish: it asks GitHub about a limited number of orgs. */
export function IncompleteNotice({ what, onRetry }: IncompleteNoticeProps): ReactElement {
  return (
    <Banner
      role="status"
      action={
        <Button size="small" onClick={onRetry}>
          Check again
        </Button>
      }
    >
      Some {what} may be missing: targus has not checked all of your GitHub orgs yet.
    </Banner>
  );
}
