import { useBlocker } from '@tanstack/react-router';

/** Someone is about to leave the page: carry on, or stay. Null while nobody is. */
export interface Leaving {
  readonly leave: () => void;
  readonly stay: () => void;
}

/**
 * While `active`, following a link in the app waits for an answer, and closing or reloading the tab
 * has the browser ask.
 */
export function useLeaveGuard(active: boolean): Leaving | null {
  const blocker = useBlocker({
    shouldBlockFn: () => active,
    enableBeforeUnload: () => active,
    withResolver: true,
  });
  return blocker.status === 'blocked' ? { leave: blocker.proceed, stay: blocker.reset } : null;
}
