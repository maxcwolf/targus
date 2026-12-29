import { useCallback, useSyncExternalStore } from 'react';

// The breakpoints of styles/tokens.css. As there, each asks for the small screen.
const phone = '(width < 640px)';
const tablet = '(width < 1024px)';
const wide = '(width < 1440px)';

/** Whether the window is a phone's. */
export function isPhone(): boolean {
  return globalThis.matchMedia(phone).matches;
}

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = globalThis.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => {
        media.removeEventListener('change', onChange);
      };
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => globalThis.matchMedia(query).matches);
}

/** Whether the window is a phone's, now and as it changes. */
export function useIsPhone(): boolean {
  return useMediaQuery(phone);
}

/** Whether the window is too narrow for a sidebar beside the page: a tablet's, or a phone's. */
export function useIsNarrow(): boolean {
  return useMediaQuery(tablet);
}

/** Whether the window is too narrow for a panel to the right of the page and a sidebar as well. */
export function useIsCrowded(): boolean {
  return useMediaQuery(wide);
}
