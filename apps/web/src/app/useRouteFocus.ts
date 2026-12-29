import { useRouterState } from '@tanstack/react-router';
import { type RefObject, useEffect, useRef } from 'react';

/** Focuses something that is no stop for Tab, so that Tab goes on from there. */
function focusOn(element: HTMLElement, options?: FocusOptions): void {
  element.tabIndex = -1;
  element.focus(options);
}

/** Past the bars and, on a page that has one, the list of stories: to the page's heading. */
export function skipToContent(page: HTMLElement): void {
  focusOn(page.querySelector('h1') ?? page);
}

/** Focuses the page's heading, unless something on the page already has focus. */
function focusHeading(page: HTMLElement): boolean {
  if (document.activeElement !== document.body) return true;
  const heading = page.querySelector('h1');
  if (!heading) return false;
  focusOn(heading, { preventScroll: true });
  return true;
}

/** Which page a match is of. The library's stories have one path, and differ in `?story=`. */
function placeOf(
  match: { readonly pathname: string; readonly search: object } | undefined,
): string | undefined {
  if (!match || !('story' in match.search)) return match?.pathname;
  return `${match.pathname} ${String(match.search.story)}`;
}

/**
 * Following a link takes the link off the page, and focus with it. Once the new page is there, its
 * heading gets focus, so a screen reader reads out where one is and Tab starts from there. A page
 * that puts focus somewhere itself keeps it, and the first page is left as the browser opened it.
 */
export function useRouteFocus(main: RefObject<HTMLElement | null>): void {
  // Of the page on screen: the address is already the next one while that loads.
  const place = useRouterState({ select: (state) => placeOf(state.matches.at(-1)) });
  const opened = useRef(place);
  useEffect(() => {
    const page = main.current;
    if (page === null || opened.current === place) return undefined;
    opened.current = place;
    if (focusHeading(page)) return undefined;
    // The heading comes with the page's data.
    const observer = new MutationObserver(() => {
      if (focusHeading(page)) observer.disconnect();
    });
    observer.observe(page, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, [main, place]);
}
