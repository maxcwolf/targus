import { type ComponentProps, type ReactElement, useId } from 'react';

import './TextField.css';

export interface TextAreaProps extends Pick<
  ComponentProps<'textarea'>,
  'onKeyDown' | 'placeholder' | 'ref'
> {
  /** Its name, which is not shown: what is around it says what to write. */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** What is wrong with the text and how to put it right. */
  readonly error?: string | undefined;
}

/** Several lines of text, in a box that grows with them. */
export function TextArea(props: TextAreaProps): ReactElement {
  const { label, error, onChange, ...rest } = props;
  const errorId = useId();
  return (
    <div className="text-field">
      <textarea
        className="text-field-input text-area"
        rows={3}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        {...rest}
      />
      {error ? (
        <p id={errorId} className="error-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
