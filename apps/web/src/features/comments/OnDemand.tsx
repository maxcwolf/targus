import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { useDraft, writeDraft } from '../../components/drafts.ts';
import { Composer } from './Composer.tsx';

export interface OnDemandProps {
  /** The button that opens the box: its text, and its whole name for a screen reader. */
  readonly open: string;
  readonly name: string;
  /** What the box has in it when it opens. */
  readonly initial?: string;
  readonly draftKey: string;
  readonly submitLabel: string;
  readonly error: Error | null;
  readonly onSubmit: (text: string) => void;
  /** What stands there while the box is closed, with the button that opens it. */
  readonly children?: (button: ReactElement | null) => ReactNode;
}

/**
 * Focus goes along between the box and the button that opens it when the reviewer goes from one to the
 * other, and only then: they may be typing elsewhere when the box comes back by itself.
 */
function useFocusAlong(isOpen: boolean) {
  const box = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const isGoing = useRef(false);
  useEffect(() => {
    if (!isGoing.current) return;
    isGoing.current = false;
    opener.current?.focus();
    const { current } = box;
    current?.focus();
    // Where the text goes on: the browser would put the caret before it.
    current?.setSelectionRange(current.value.length, current.value.length);
    // The buttons under the box too, which can be past the edge of a long discussion.
    current?.form?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);
  const go = (): void => {
    isGoing.current = true;
  };
  return { box, opener, go };
}

/**
 * A box to write in that is there while it has a draft: after the button that opens it, and again when
 * what was sent from it could not be stored.
 */
export function OnDemand(props: OnDemandProps): ReactElement {
  const { open, name, initial = '', draftKey, submitLabel, error, onSubmit } = props;
  const isOpen = useDraft(draftKey) !== null;
  const [justOpened, setJustOpened] = useState(false);
  const { box, opener, go } = useFocusAlong(isOpen);
  const close = (): void => {
    go();
    setJustOpened(false);
    writeDraft(draftKey, null);
  };
  if (isOpen) {
    return (
      <Composer
        ref={box}
        label={name}
        draftKey={draftKey}
        submitLabel={submitLabel}
        error={error}
        justOpened={justOpened}
        onSubmit={(text) => {
          close();
          if (text !== initial.trim()) onSubmit(text);
        }}
        secondary={() => (
          <Button size="small" variant="ghost" onClick={close}>
            Cancel
          </Button>
        )}
      />
    );
  }
  const button = (
    <Button
      ref={opener}
      size="small"
      variant="ghost"
      aria-label={name}
      onClick={() => {
        go();
        setJustOpened(true);
        writeDraft(draftKey, initial);
      }}
    >
      {open}
    </Button>
  );
  return <>{props.children ? props.children(button) : button}</>;
}
