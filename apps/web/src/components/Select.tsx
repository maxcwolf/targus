import type { ReactElement } from 'react';

import './Select.css';

export interface SelectOption<Id extends string> {
  readonly id: Id;
  readonly label: string;
}

export interface SelectProps<Id extends string> {
  /** Names what is picked: "Branch". */
  readonly label: string;
  readonly options: readonly SelectOption<Id>[];
  readonly value: Id;
  readonly onSelect: (id: Id) => void;
  readonly className?: string;
}

/** Picks one of a list too long for `Tabs`. It is the browser's own, so a phone shows its wheel. */
export function Select<Id extends string>(props: SelectProps<Id>): ReactElement {
  const { label, options, value, onSelect, className } = props;
  return (
    <select
      className={className === undefined ? 'select' : `select ${className}`}
      aria-label={label}
      value={value}
      onChange={(event) => {
        const picked = options.find(({ id }) => id === event.target.value);
        if (picked) onSelect(picked.id);
      }}
    >
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
