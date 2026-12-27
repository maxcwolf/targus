import { type ReactElement, useId, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { Switch } from '../../components/Switch.tsx';
import type { ArgControl, ArgRow } from './arg-controls.ts';
import type { LiveStory } from './useLiveStory.ts';

interface FieldProps {
  /** The id its label points to. */
  readonly id: string;
  readonly value: unknown;
  readonly onChange: (value: unknown) => void;
}

/**
 * What is typed in a field while it has focus. The value itself comes back from the preview a
 * moment later, which must not take back a letter typed since.
 */
function useDraft(shown: string): {
  readonly text: string;
  readonly type: (text: string) => void;
  readonly leave: () => void;
} {
  const [draft, setDraft] = useState<string | null>(null);
  return {
    text: draft ?? shown,
    type: setDraft,
    leave: () => {
      setDraft(null);
    },
  };
}

/** What a field shows of its value, which `argRows` has made sure is text or a number. */
function shownValue(value: unknown): string {
  if (value == null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function TextField({ id, value, onChange }: FieldProps): ReactElement {
  const { text, type, leave } = useDraft(shownValue(value));
  return (
    <textarea
      id={id}
      className="field"
      rows={Math.min(4, text.split('\n').length)}
      value={text}
      onChange={(event) => {
        type(event.target.value);
        onChange(event.target.value);
      }}
      onBlur={leave}
    />
  );
}

function NumberField(
  props: FieldProps & { readonly control: Extract<ArgControl, { kind: 'number' }> },
): ReactElement {
  const { id, value, onChange, control } = props;
  const { text, type, leave } = useDraft(shownValue(value));
  return (
    <input
      id={id}
      className="field"
      type="number"
      inputMode="decimal"
      min={control.min}
      max={control.max}
      step={control.step ?? 'any'}
      value={text}
      onChange={(event) => {
        const typed = event.target.valueAsNumber;
        type(event.target.value);
        onChange(Number.isNaN(typed) ? undefined : typed);
      }}
      onBlur={leave}
    />
  );
}

type ChoiceProps = FieldProps & {
  readonly control: Extract<ArgControl, { kind: 'select' | 'radio' }>;
};

/** The options go by their place in the list, since a value may be a number, or nothing at all. */
function SelectField({ id, value, onChange, control }: ChoiceProps): ReactElement {
  const { options } = control;
  const index = options.findIndex((option) => option.value === value);
  return (
    <select
      id={id}
      className="field"
      value={index}
      onChange={(event) => {
        onChange(options[Number(event.target.value)]?.value);
      }}
    >
      {index === -1 ? (
        <option value={-1} disabled>
          Choose…
        </option>
      ) : null}
      {options.map(({ label }, place) => (
        <option key={place} value={place}>
          {label}
        </option>
      ))}
    </select>
  );
}

function RadioField({ id, value, onChange, control }: ChoiceProps): ReactElement {
  return (
    <div className="field-options">
      {control.options.map((option, place) => (
        <label key={place}>
          <input
            type="radio"
            name={id}
            checked={option.value === value}
            onChange={() => {
              onChange(option.value);
            }}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

type FieldControl = Exclude<ArgControl, { readonly kind: 'none' }>;

function Field(props: FieldProps & { readonly control: FieldControl }): ReactElement {
  const { control, ...field } = props;
  switch (control.kind) {
    case 'text':
      return <TextField {...field} />;
    case 'number':
      return <NumberField {...field} control={control} />;
    case 'select':
      return <SelectField {...field} control={control} />;
    case 'radio':
      return <RadioField {...field} control={control} />;
    case 'boolean':
      return <Switch id={field.id} checked={field.value === true} onChange={field.onChange} />;
  }
}

function Row(props: { readonly row: ArgRow; readonly setArg: LiveStory['setArg'] }): ReactElement {
  const { row, setArg } = props;
  const { name, control, value, text } = row;
  const id = useId();
  const onChange = (next: unknown): void => {
    setArg(name, next);
  };
  // A list of radio buttons has no one element for a label to point to, and text needs none.
  const single = control.kind !== 'radio' && control.kind !== 'none';
  return (
    <div className="arg" role={single ? undefined : 'group'} aria-label={single ? undefined : name}>
      {single ? <label htmlFor={id}>{name}</label> : <span className="arg-name">{name}</span>}
      {control.kind === 'none' ? (
        <span className="mono arg-value">{text}</span>
      ) : (
        <Field {...{ id, control, value, onChange }} />
      )}
    </div>
  );
}

/** Storybook's controls: the args of the story on screen, to change while looking at it. */
export function Controls({ live }: { readonly live: LiveStory }): ReactElement {
  const { args = [], setArg, resetArgs } = live;
  const canChange = args.some(({ control }) => control.kind !== 'none');
  return (
    <section className="controls" aria-label="Controls">
      <header className="controls-header">
        <h2>Controls</h2>
        {canChange ? (
          <Button size="small" onClick={resetArgs}>
            Reset
          </Button>
        ) : null}
      </header>
      {live.args && !canChange ? (
        <p className="muted">
          {args.length === 0
            ? 'This story has no controls.'
            : 'None of its values can be changed here.'}
        </p>
      ) : null}
      {args.map((row) => (
        <Row key={row.name} row={row} setArg={setArg} />
      ))}
    </section>
  );
}
