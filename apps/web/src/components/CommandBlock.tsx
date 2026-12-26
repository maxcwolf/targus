import type { ReactElement } from 'react';

import { CopyButton } from './CopyButton.tsx';
import './CommandBlock.css';

/** Something to run in a terminal, with a button to copy it. `label` names it: "the capture". */
export function CommandBlock(props: {
  readonly command: string;
  readonly label: string;
}): ReactElement {
  return (
    <div className="command-block">
      <pre>{props.command}</pre>
      <CopyButton text={props.command} label={`Copy ${props.label}`} />
    </div>
  );
}
