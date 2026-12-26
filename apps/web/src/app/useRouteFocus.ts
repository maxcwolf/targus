import { useRouterState } from '@tanstack/react-router';
import { type RefObject, useEffect, useRef } from 'react';

/** Focuses the page's heading, unless something on the page already has focus. */
function focusHeading(page: HTMLElement): boolean {
  if (document.activeElement !== document.body) return true;
  const heading = page.querySelector('h1');
  if (!heading) return false;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  return true;
}

/**
 * Following a link takes the link off the page, and focus with it. Once the new page is there, its
 * heading gets focus, so a screen reader reads out where one is and Tab starts from there. A page
 * that puts focus somewhere itself keeps it, and the first page is left as the browser opened it.
 */
export function useRouteFocus(main: RefObject<HTMLElement | null>): void {
  // Of the page on screen: the address is already the next one while that loads.
  const pathname = useRouterState({ select: (state) => state.matches.at(-1)?.pathname });
  const opened = useRef(pathname);
  useEffect(() => {
    const page = main.current;
    if (page === null || opened.current === pathname) return undefined;
    opened.current = pathname;
    if (focusHeading(page)) return undefined;
    // The heading comes with the page's data.
    const observer = new MutationObserver(() => {
      if (focusHeading(page)) observer.disconnect();
    });
    observer.observe(page, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, [main, pathname]);
}
