import type { ComponentProps, ReactElement } from 'react';

import { type ButtonStyle, buttonClass } from './button-class.ts';
import { Tooltip } from './Tooltip.tsx';
import './Button.css';

export interface ButtonProps extends Omit<ComponentProps<'button'>, 'type' | 'title'>, ButtonStyle {
  /** `submit` sends the form the button is in. */
  readonly type?: 'button' | 'submit';
  /** Its action is running. The button does nothing then, but keeps keyboard focus. */
  readonly busy?: boolean | undefined;
  /** Says more than the text on it, such as its key. */
  readonly tooltip?: string | undefined;
}

/**
 * A button with text. `primary` is the one main action of a view, `ghost` the way out of one, and
 * `danger` one that cannot be taken back.
 * A link that looks like a button takes `buttonClass()`.
 */
export function Button(props: ButtonProps): ReactElement {
  const { variant, size, busy = false, tooltip, className, onClick, ...rest } = props;
  const classes = buttonClass({ variant, size });
  const button = (describedBy?: string): ReactElement => (
    <button
      type="button"
      className={className ? `${classes} ${className}` : classes}
      // Not `disabled`: a disabled button drops focus to the page body, and the reviewer's place.
      aria-describedby={describedBy}
      aria-disabled={busy ? true : undefined}
      aria-busy={busy ? true : undefined}
      onClick={busy ? undefined : onClick}
      {...rest}
    />
  );
  return tooltip === undefined ? button() : <Tooltip text={tooltip}>{button}</Tooltip>;
}
