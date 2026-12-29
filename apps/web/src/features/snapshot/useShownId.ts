import { type RefObject, useEffect, useRef } from 'react';

/** The id of the snapshot on screen, or null once the page has gone, for async callbacks. */
export function useShownId(snapshotId: string): RefObject<string | null> {
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = snapshotId;
    return () => {
      shown.current = null;
    };
  }, [snapshotId]);
  return shown;
}
