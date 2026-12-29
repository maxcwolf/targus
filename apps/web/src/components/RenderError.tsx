import type { ReactElement } from 'react';

import { CopyButton } from './CopyButton.tsx';
import './RenderError.css';

/** What the story threw, in full: a stack trace can be long, so it scrolls and can be copied. */
export function RenderError({ text }: { readonly text: string }): ReactElement {
  return (
    <div className="render-error">
      <pre tabIndex={0} aria-label="Render error">
        {text}
      </pre>
      <CopyButton text={text} label="Copy the error" />
    </div>
  );
}
