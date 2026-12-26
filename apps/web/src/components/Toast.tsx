import type { ReactElement, ReactNode } from 'react';
import './Toast.css';

export interface ToastProps {
  readonly message: string | null;
  /** Changes on every new message, so the fade animation restarts. */
  readonly id: number;
  /** A link to what can be done about it, which has to be possible elsewhere too: the toast goes away. */
  readonly action?: ReactNode;
}

/**
 * A short-lived confirmation, bottom-center. The parent clears `message` to hide it. The region
 * around it stays, since a screen reader may not read out one that arrives with its text.
 */
export function Toast({ message, id, action = null }: ToastProps): ReactElement {
  return (
    <div role="status">
      {message === null ? null : (
        <div key={id} className={action === null ? 'toast' : 'toast with-action'}>
          {message}
          {action}
        </div>
      )}
    </div>
  );
}
