import { type ComponentProps, type ReactElement, type ReactNode, useId } from 'react';

import './TextField.css';

type InputProps = Pick<
  ComponentProps<'input'>,
  'inputMode' | 'maxLength' | 'name' | 'placeholder' | 'readOnly' | 'ref'
>;

export interface TextFieldProps extends InputProps {
  readonly label: ReactNode;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** What the value does, in a sentence or two. */
  readonly hint?: ReactNode;
  /** What is wrong with the value and how to put it right. */
  readonly error?: string | undefined;
}

/** A line of text to fill in, with its label above it and its hint and error below. */
export function TextField(props: TextFieldProps): ReactElement {
  const { label, hint, error, onChange, ...input } = props;
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(' ');
  return (
    <div className="text-field">
      <label className="text-field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        className="text-field-input"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        {...input}
      />
      {error ? (
        <p id={errorId} className="error-text">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
