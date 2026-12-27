import type { ReactElement } from 'react';

import { Button } from './Button.tsx';
import './LoadFailed.css';

export interface LoadFailedProps {
  /** What is missing, in the middle of a sentence: "the props of this story". */
  readonly what: string;
  readonly onRetry: () => void;
}

/** In place of a part of the page that could not be loaded, which the rest does well without. */
export function LoadFailed({ what, onRetry }: LoadFailedProps): ReactElement {
  return (
    <div className="load-failed">
      <p>Could not load {what}.</p>
      <Button size="small" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
