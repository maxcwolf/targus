import {
  createContext,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { CheckIcon } from './icons.tsx';
import './Menu.css';

/** Closes the menu an item is in, and gives focus back to the menu's button. */
const CloseMenuContext = createContext<() => void>(() => undefined);

/** Where the arrow keys, Home and End go from the item at `index` (-1: none) of `count`. */
function targetIndex(key: string, index: number, count: number): number | undefined {
  if (key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowUp') return index <= 0 ? count - 1 : index - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

/** The room kept between the popup and the left edge of the window, in CSS pixels. */
const edge = 8;

/** The popup ends where its button does. One whose button is far to the left is moved into sight. */
function moveIntoSight(popup: HTMLElement | null): void {
  if (popup === null) return;
  const hidden = edge - popup.getBoundingClientRect().left;
  if (hidden > 0) popup.style.translate = `${String(hidden)}px`;
}

function MenuPopup(props: {
  readonly id: string;
  readonly label: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}): ReactElement {
  const popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    moveIntoSight(popup.current);
  }, []);
  const items = (): HTMLElement[] => [
    ...(popup.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []),
  ];
  useEffect(() => {
    popup.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
  }, []);
  const onKeyDown = (event: KeyboardEvent): void => {
    // The page's own shortcuts wait while a menu is open.
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Tab') {
      // Focus goes back to the button first, so Tab moves on from there.
      props.onClose();
      return;
    }
    const all = items();
    const index = all.findIndex((item) => item === document.activeElement);
    const target = targetIndex(event.key, index, all.length);
    if (target === undefined) return;
    event.preventDefault();
    all[target]?.focus();
  };
  return (
    <div
      ref={popup}
      id={props.id}
      role="menu"
      aria-label={props.label}
      className="menu-popup"
      onKeyDown={onKeyDown}
    >
      {props.children}
    </div>
  );
}

/** Calls `close` on a press anywhere outside `inside`. */
function useOutsidePress(
  active: boolean,
  inside: RefObject<HTMLElement | null>,
  close: () => void,
): void {
  useEffect(() => {
    if (!active) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && inside.current?.contains(event.target)) return;
      close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [active, inside, close]);
}

export interface MenuProps {
  /** Names the button and the menu it opens. */
  readonly label: string;
  /** What the button shows. */
  readonly trigger: ReactNode;
  /** `MenuItem`s and `MenuChoice`s. */
  readonly children: ReactNode;
}

/** A button that opens a menu of actions: arrows, Home and End move in it, Escape closes it. */
export function Menu({ label, trigger, children }: MenuProps): ReactElement {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [dismiss] = useState(() => () => {
    setOpen(false);
  });
  const close = (): void => {
    button.current?.focus();
    dismiss();
  };
  useOutsidePress(open, root, dismiss);
  return (
    <div ref={root} className="menu">
      <button
        ref={button}
        type="button"
        className="menu-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {trigger}
      </button>
      {open ? (
        <CloseMenuContext value={close}>
          <MenuPopup id={id} label={label} onClose={close}>
            {children}
          </MenuPopup>
        </CloseMenuContext>
      ) : null}
    </div>
  );
}

/** One action. Choosing it closes the menu. */
export function MenuItem(props: {
  readonly onSelect: () => void;
  readonly children: ReactNode;
}): ReactElement {
  const close = useContext(CloseMenuContext);
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className="menu-item"
      onClick={() => {
        close();
        props.onSelect();
      }}
    >
      {props.children}
    </button>
  );
}

export interface MenuChoiceProps<Id extends string> {
  readonly label: string;
  readonly options: readonly { readonly id: Id; readonly label: string }[];
  readonly value: Id;
  readonly onChange: (id: Id) => void;
}

/** A setting with a few values, one of them on. The menu stays open, so the change can be seen. */
export function MenuChoice<Id extends string>(props: MenuChoiceProps<Id>): ReactElement {
  return (
    <div role="group" aria-label={props.label} className="menu-choice">
      <span className="menu-label" aria-hidden="true">
        {props.label}
      </span>
      {props.options.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={id === props.value}
          tabIndex={-1}
          className="menu-item"
          onClick={() => {
            props.onChange(id);
          }}
        >
          {label}
          {id === props.value ? <CheckIcon /> : null}
        </button>
      ))}
    </div>
  );
}
