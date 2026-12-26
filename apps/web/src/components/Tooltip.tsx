import {
  type PointerEvent,
  type ReactElement,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import './Tooltip.css';

export interface TooltipProps {
  readonly text: string;
  /** Renders the control. Its `aria-describedby` has to be the id it gets, set while shown. */
  readonly children: (describedBy: string | undefined) => ReactElement;
}

/** Space kept between the bubble and the control, and the bubble and the window's edges. */
const gap = 6;

/** Under the control, centred on it; above it when there is no room below. Never off screen. */
function place(anchor: DOMRect, bubble: DOMRect): { readonly left: number; readonly top: number } {
  const centred = anchor.left + (anchor.width - bubble.width) / 2;
  const below = anchor.bottom + gap;
  return {
    left: Math.max(gap, Math.min(centred, window.innerWidth - bubble.width - gap)),
    top: below + bubble.height > window.innerHeight ? anchor.top - gap - bubble.height : below,
  };
}

function Bubble(props: {
  readonly id: string;
  readonly text: string;
  readonly anchor: RefObject<HTMLElement | null>;
}): ReactElement {
  const { id, text, anchor } = props;
  const bubble = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!anchor.current || !bubble.current) return;
    const at = place(
      anchor.current.getBoundingClientRect(),
      bubble.current.getBoundingClientRect(),
    );
    bubble.current.style.left = `${at.left}px`;
    bubble.current.style.top = `${at.top}px`;
  }, [anchor, text]);
  return (
    <span ref={bubble} id={id} role="tooltip" className="tooltip">
      {text}
    </span>
  );
}

/** Closes on Escape, wherever focus is. That press does nothing else (WCAG 1.4.13). */
function useEscape(active: boolean, close: () => void): void {
  useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [active, close]);
}

/**
 * A short explanation of a control, shown on hover and on keyboard focus. The bubble hangs off the
 * page's body (or the open dialog), so no scrolling box cuts it off. It only adds to a control's
 * name, never replaces it: a touch screen never shows it.
 */
export function Tooltip({ text, children }: TooltipProps): ReactElement {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  const show = (): void => {
    setHost(anchor.current?.closest('dialog') ?? document.body);
  };
  const [hide] = useState(() => () => {
    setHost(null);
  });
  useEscape(host !== null, hide);
  return (
    <span
      ref={anchor}
      className="tooltip-anchor"
      onPointerEnter={(event: PointerEvent) => {
        if (event.pointerType !== 'touch') show();
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onClick={hide}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) show();
      }}
      onBlur={hide}
    >
      {children(host ? id : undefined)}
      {host ? createPortal(<Bubble id={id} text={text} anchor={anchor} />, host) : null}
    </span>
  );
}
