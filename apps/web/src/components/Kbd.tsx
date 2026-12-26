import type { ReactElement } from 'react';

import './Kbd.css';

/** A key on the keyboard. */
export function Kbd({ children }: { readonly children: string }): ReactElement {
  return <kbd className="kbd">{children}</kbd>;
}
