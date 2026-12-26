import type { ComponentProps, ReactElement } from 'react';

import { Tooltip } from './Tooltip.tsx';
import './IconButton.css';

export interface IconButtonProps extends Omit<
  ComponentProps<'button'>,
  'type' | 'title' | 'aria-label'
> {
  /** What the button does: its name for a screen reader, and its tooltip. */
  readonly label: string;
  /** A tooltip that says more than the label. */
  readonly tooltip?: string | undefined;
  /** Its action is running. The button does nothing then, but keeps keyboard focus. */
  readonly busy?: boolean | undefined;
}

/** A button that is only an icon, so it cannot be made without a name. */
export function IconButton(props: IconButtonProps): ReactElement {
  const { label, tooltip = label, busy = false, className, onClick, ...rest } = props;
  return (
    <Tooltip text={tooltip}>
      {(describedBy) => (
        <button
          type="button"
          className={className ? `icon-button ${className}` : 'icon-button'}
          aria-label={label}
          aria-describedby={tooltip === label ? undefined : describedBy}
          aria-disabled={busy ? true : undefined}
          aria-busy={busy ? true : undefined}
          onClick={busy ? undefined : onClick}
          {...rest}
        />
      )}
    </Tooltip>
  );
}
