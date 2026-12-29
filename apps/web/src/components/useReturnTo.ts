import { useLayoutEffect } from 'react';

/**
 * Coming back to a list from one of its items: brings the element with this id to the middle of the
 * window, clear of the bars, with focus on the link in it. Nothing without an id, or such an element.
 */
export function useReturnTo(id: string | undefined): void {
  useLayoutEffect(() => {
    const item = id === undefined || id === '' ? null : document.getElementById(id);
    if (item === null) return;
    item.scrollIntoView({ block: 'center' });
    item.querySelector('a')?.focus({ preventScroll: true });
  }, [id]);
}
