import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

const AnnounceContext = createContext<(text: string) => void>(() => undefined);

/**
 * Around the whole app: the one place where a screen reader is told what changed on the page. It is
 * always there and only its text changes, since a live region that arrives with its text is often
 * not read out.
 */
export function Announcer({ children }: { readonly children: ReactNode }): ReactElement {
  const [said, setSaid] = useState({ id: 0, text: '' });
  const [announce] = useState(() => (text: string) => {
    setSaid(({ id }) => ({ id: id + 1, text }));
  });
  return (
    <AnnounceContext value={announce}>
      {children}
      <div className="sr-only" aria-live="polite" data-testid="announcer">
        {/* A new element each time, or the same words twice would be no change. */}
        <p key={said.id}>{said.text}</p>
      </div>
    </AnnounceContext>
  );
}

/** Long enough for typing, or a key held down, to come to rest. */
const pauseMs = 400;

/**
 * Tells a screen reader `text` whenever `about` has changed: the story now on screen, or the search
 * and what it found. What the page opens with is not told, as its heading has focus then.
 */
export function useAnnounce(about: string, text: string): void {
  const announce = useContext(AnnounceContext);
  const told = useRef(about);
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  });
  useEffect(() => {
    if (told.current === about) return undefined;
    const timer = setTimeout(() => {
      told.current = about;
      announce(latest.current);
    }, pauseMs);
    return () => {
      clearTimeout(timer);
    };
  }, [announce, about]);
}
