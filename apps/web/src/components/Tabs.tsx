import type { ReactElement } from 'react';
import './Tabs.css';

export interface TabItem<Id extends string> {
  readonly id: Id;
  readonly label: string;
  readonly count?: number;
}

export interface TabsProps<Id extends string> {
  readonly label: string;
  readonly items: readonly TabItem<Id>[];
  readonly active: Id;
  readonly onSelect: (id: Id) => void;
  /** Render as a joined segmented control instead of loose tabs. */
  readonly segmented?: boolean;
}

/**
 * A row of buttons of which one is on; the parent owns which. They switch what the page shows rather
 * than open panels of their own, so to a screen reader they are pressed buttons, not tabs.
 */
export function Tabs<Id extends string>({
  label,
  items,
  active,
  onSelect,
  segmented = false,
}: TabsProps<Id>): ReactElement {
  return (
    <div role="group" aria-label={label} className={segmented ? 'tabs segmented' : 'tabs'}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={item.id === active}
          className={segmented ? 'segment' : 'tab'}
          onClick={() => {
            onSelect(item.id);
          }}
        >
          {item.label}
          {item.count === undefined ? null : <span className="tab-count">{item.count}</span>}
        </button>
      ))}
    </div>
  );
}
