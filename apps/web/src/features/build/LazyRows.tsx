import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

export interface LazyRowsProps {
  /** How many rows `children` renders, to leave room for them. */
  readonly count: number;
  /** Render them at once: they are near the top, or hold the row to go to. */
  readonly eager: boolean;
  readonly children: () => ReactNode;
}

/**
 * Table rows that are rendered once they come within a screen or so of the window, and an empty row
 * of about their height until then. A build can have thousands of stories, each with links, buttons
 * and a picture, and rendering them all would freeze the page on every decision.
 */
export function LazyRows({ count, eager, children }: LazyRowsProps): ReactElement {
  const [seen, setSeen] = useState(false);
  const room = useRef<HTMLTableRowElement>(null);
  const shown = seen || eager;
  useEffect(() => {
    if (shown || !room.current) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: '1200px 0px' },
    );
    observer.observe(room.current);
    return () => {
      observer.disconnect();
    };
  }, [shown]);
  if (shown) return <>{children()}</>;
  return (
    <tr ref={room} className="rows-to-come" style={{ '--rows': count } as CSSProperties}>
      <td colSpan={3} />
    </tr>
  );
}
