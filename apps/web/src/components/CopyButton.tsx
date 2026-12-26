import { type ReactElement, useState } from 'react';

import { Button } from './Button.tsx';

type Outcome = 'copied' | 'failed' | null;

const said: Record<'copied' | 'failed', string> = {
  copied: 'Copied',
  failed: 'Could not copy',
};

export interface CopyButtonProps {
  readonly text: string;
  /** Names what is copied: "Copy the token". */
  readonly label: string;
  readonly onCopied?: () => void;
}

/** Copies `text` to the clipboard and says whether it worked. */
export function CopyButton(props: CopyButtonProps): ReactElement {
  const [outcome, setOutcome] = useState<Outcome>(null);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(props.text);
      setOutcome('copied');
      props.onCopied?.();
    } catch {
      // The browser refused, or the page is not on https; the text can still be selected.
      setOutcome('failed');
    }
  };
  return (
    <span className="button-group">
      <Button size="small" aria-label={props.label} onClick={() => void copy()}>
        Copy
      </Button>
      <span role="status" className="muted">
        {outcome === null ? '' : said[outcome]}
      </span>
    </span>
  );
}
