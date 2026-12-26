import { useBlocker } from '@tanstack/react-router';
import type { ReactElement, ReactNode } from 'react';

import { Button } from './Button.tsx';
import { Dialog } from './Dialog.tsx';

export interface LeaveGuardProps {
  /** Whether leaving now would lose something. */
  readonly active: boolean;
  /** The question: "Leave without saving?". */
  readonly title: string;
  /** The answer that goes on and loses it. */
  readonly leaveLabel: string;
  /** What is lost. */
  readonly children: ReactNode;
}

/**
 * While `active`, following a link in the app asks first, and closing or reloading the tab has the
 * browser ask.
 */
export function LeaveGuard(props: LeaveGuardProps): ReactElement | null {
  const { active, title, leaveLabel, children } = props;
  const blocker = useBlocker({
    shouldBlockFn: () => active,
    enableBeforeUnload: () => active,
    withResolver: true,
  });
  if (blocker.status !== 'blocked') return null;
  return (
    <Dialog title={title} onClose={blocker.reset}>
      <p>{children}</p>
      <div className="dialog-actions">
        <Button variant="primary" onClick={blocker.reset}>
          Stay
        </Button>
        <Button onClick={blocker.proceed}>{leaveLabel}</Button>
      </div>
    </Dialog>
  );
}
