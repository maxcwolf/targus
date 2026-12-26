import type { ReactElement } from 'react';

import { Tooltip } from './Tooltip.tsx';
import './Tabs.css';

export interface TabItem<Id extends string> {
  readonly id: Id;
  readonly label: string;
  readonly count?: number;
  /** Says more than the label, such as the key that picks it. */
  readonly tooltip?: string;
}

export interface TabsProps<Id extends string> {
  readonly label: string;
  readonly items: readonly TabItem<Id>[];
  readonly active: Id;
  readonly onSelect: (id: Id) => void;
  /** Render as a joined segmented control instead of loose tabs. */
  readonly segmented?: boolean;
  /** Shorter, for a control inside a toolbar. */
  readonly small?: boolean;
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
  small = false,
}: TabsProps<Id>): ReactElement {
  const button = (item: TabItem<Id>, describedBy?: string): ReactElement => (
    <button
      key={item.id}
      type="button"
      aria-pressed={item.id === active}
      aria-describedby={describedBy}
      className={segmented ? 'segment' : 'tab'}
      onClick={() => {
        onSelect(item.id);
      }}
    >
      {item.label}
      {item.count === undefined ? null : <span className="tab-count">{item.count}</span>}
    </button>
  );
  const look = [segmented ? 'tabs segmented' : 'tabs', small ? 'small' : ''].join(' ').trim();
  return (
    <div role="group" aria-label={label} className={look}>
      {items.map((item) =>
        item.tooltip === undefined ? (
          button(item)
        ) : (
          <Tooltip key={item.id} text={item.tooltip}>
            {(describedBy) => button(item, describedBy)}
          </Tooltip>
        ),
      )}
    </div>
  );
}
