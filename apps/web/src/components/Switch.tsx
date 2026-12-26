import type { ReactElement } from 'react';

import './Switch.css';

export interface SwitchProps {
  /** For the `<label>` that names it. */
  readonly id: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly 'aria-describedby'?: string;
  readonly onChange: (checked: boolean) => void;
}

/** A setting that is on or off, and changes at once. */
export function Switch({ onChange, ...input }: SwitchProps): ReactElement {
  return (
    <input
      {...input}
      type="checkbox"
      role="switch"
      className="switch"
      onChange={(event) => {
        onChange(event.target.checked);
      }}
    />
  );
}
