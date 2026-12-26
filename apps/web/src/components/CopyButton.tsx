import { type ReactElement, useState } from 'react';

import { Button } from './Button.tsx';

type Outcome = 'copied' | 'failed' | null;

const said: Record<'copied' | 'failed', string> = {
  copied: 'Copied',
  failed: 'Could not copy',
};

/** Copies `text` to the clipboard and says whether it worked. `label` names what is copied. */
export function CopyButton(props: { readonly text: string; readonly label: string }): ReactElement {
  const [outcome, setOutcome] = useState<Outcome>(null);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(props.text);
      setOutcome('copied');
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
