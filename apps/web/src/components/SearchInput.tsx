import type { ReactElement } from 'react';

import './SearchInput.css';

export interface SearchInputProps {
  /** What is searched, as its name and its placeholder: "Find stories". */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}

/** A box that filters what is on the page as you type. Escape empties it, and only then leaves. */
export function SearchInput({ label, value, onChange }: SearchInputProps): ReactElement {
  return (
    <input
      type="search"
      className="search-input"
      value={value}
      placeholder={label}
      aria-label={label}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || value === '') return;
        // Or the same press would also close the drawer the box is in.
        event.preventDefault();
        onChange('');
      }}
    />
  );
}
