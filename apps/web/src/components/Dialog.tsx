import {
  type DialogHTMLAttributes,
  type ReactElement,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';

import { CloseIcon } from './icons.tsx';
import { IconButton } from './IconButton.tsx';
import './Dialog.css';

export interface DialogProps {
  readonly title: string;
  /** Escape, the close button or a click beside the dialog. The parent then stops rendering it. */
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * Handlers that close the dialog on a press beside it. The press has to start there too: selecting
 * text in a field and letting go outside also ends in a click on the dialog. The content fills the
 * dialog, so only the backdrop hits the element itself.
 */
function usePressBeside(
  onClose: () => void,
): Pick<DialogHTMLAttributes<HTMLDialogElement>, 'onPointerDown' | 'onClick'> {
  const startedBeside = useRef(false);
  return {
    onPointerDown: (event) => {
      startedBeside.current = event.target === event.currentTarget;
    },
    onClick: (event) => {
      if (startedBeside.current && event.target === event.currentTarget) onClose();
    },
  };
}

/**
 * The native modal dialog, open for as long as it is rendered. The browser makes the page behind it
 * inert, so focus stays inside, and gives focus back where it was when it closes.
 */
function Modal(props: DialogProps & { readonly className: string }): ReactElement {
  const { title, onClose, className, children } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const pressBeside = usePressBeside(onClose);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // The browser would focus the close button, and its tooltip would cover what was opened.
    heading.current?.focus();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={className}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // The parent closes it, by no longer rendering it.
        event.preventDefault();
        onClose();
      }}
      {...pressBeside}
    >
      <div className="dialog-content">
        <header className="dialog-header">
          <h2 ref={heading} id={titleId} tabIndex={-1}>
            {title}
          </h2>
          <IconButton label="Close" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** A window over the page for one short task or answer. */
export function Dialog(props: DialogProps): ReactElement {
  return <Modal {...props} className="dialog" />;
}

export interface DrawerProps extends DialogProps {
  /** The edge it comes from. One from the bottom leaves the upper half of the page in sight. */
  readonly from?: 'left' | 'bottom';
}

/** A panel from an edge of the window, for what is a column on a wide screen. */
export function Drawer({ from = 'left', ...props }: DrawerProps): ReactElement {
  return <Modal {...props} className={`dialog drawer drawer-${from}`} />;
}
