import type { ReactElement } from 'react';
import './Toast.css';

export interface ToastProps {
  readonly message: string | null;
  /** Changes on every new message, so the fade animation restarts. */
  readonly id: number;
}

/**
 * A short-lived confirmation, bottom-center. The parent clears `message` to hide it. The region
 * around it stays, since a screen reader may not read out one that arrives with its text.
 */
export function Toast({ message, id }: ToastProps): ReactElement {
  return (
    <div role="status">
      {message === null ? null : (
        <div key={id} className="toast">
          {message}
        </div>
      )}
    </div>
  );
}
