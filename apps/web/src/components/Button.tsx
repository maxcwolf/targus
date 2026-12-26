import type { ComponentProps, ReactElement } from 'react';

import { type ButtonStyle, buttonClass } from './button-class.ts';
import './Button.css';

export interface ButtonProps extends Omit<ComponentProps<'button'>, 'type'>, ButtonStyle {
  /** Its action is running. The button does nothing then, but keeps keyboard focus. */
  readonly busy?: boolean | undefined;
}

/**
 * A button with text. `primary` is the one main action of a view, `ghost` the way out of one.
 * A link that looks like a button takes `buttonClass()`.
 */
export function Button(props: ButtonProps): ReactElement {
  const { variant, size, busy = false, className, onClick, ...rest } = props;
  const classes = buttonClass({ variant, size });
  return (
    <button
      type="button"
      className={className ? `${classes} ${className}` : classes}
      // Not `disabled`: a disabled button drops focus to the page body, and the reviewer's place.
      aria-disabled={busy ? true : undefined}
      aria-busy={busy ? true : undefined}
      onClick={busy ? undefined : onClick}
      {...rest}
    />
  );
}
