import { useState } from 'react';

/**
 * State that belongs to the snapshot on screen: with another one it is `initial` again, and also
 * when the reviewer comes back to the first. Reset while rendering, because an effect would show
 * the old value once; a late `set` from a snapshot that has left the screen changes nothing.
 */
export function usePerSnapshot<T>(snapshotId: string, initial: T): [T, (value: T) => void] {
  const [kept, setKept] = useState({ snapshotId, value: initial });
  const current = kept.snapshotId === snapshotId ? kept : { snapshotId, value: initial };
  if (current !== kept) setKept(current);
  return [
    current.value,
    (value) => {
      setKept({ snapshotId, value });
    },
  ];
}
