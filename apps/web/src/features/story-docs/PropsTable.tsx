import { type ReactElement, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { DocText } from './DocText.tsx';
import type { PropRow } from './prop-rows.ts';

/** A longer table starts with this many rows, or with as many as the story sets args. */
const firstRows = 8;
const longTable = 12;

/** Whether two values are the same, whichever quotes the source and the capture write. */
const isSame = (a: string, b: string): boolean => a.replaceAll("'", '"') === b.replaceAll("'", '"');

/**
 * What the story sets the prop to, else what the component falls back to. A prop with neither may
 * still have a value: a story with a `render` of its own can pass it without an arg.
 */
function Value({ value, defaultValue }: PropRow): ReactElement {
  if (value !== undefined) return <code>{value}</code>;
  if (defaultValue === null) return <span className="lighter">–</span>;
  return (
    <span className="lighter">
      <code>{defaultValue}</code> by default
    </span>
  );
}

/** `hasValue`: the table has a column for what the story sets. */
function Row(props: { readonly row: PropRow; readonly hasValue: boolean }): ReactElement {
  const { row, hasValue } = props;
  const { name, required, value, type, description, defaultValue } = row;
  const isDefault = value === undefined || (defaultValue !== null && isSame(value, defaultValue));
  return (
    <tr>
      <th scope="row">
        <code>{name}</code>
        {required ? <span className="prop-required"> required</span> : null}
      </th>
      {hasValue ? (
        <td>
          <Value {...row} />
        </td>
      ) : null}
      <td className="prop-about">
        {description === null ? null : <DocText text={description} />}
        {type === null ? null : (
          <p className="lighter">
            <code>{type}</code>
          </p>
        )}
        {defaultValue === null || (hasValue && isDefault) ? null : (
          <p className="lighter">
            Default <code>{defaultValue}</code>
          </p>
        )}
      </td>
    </tr>
  );
}

/**
 * Every prop of the component, with what it is in this story; what the story sets comes first. A
 * story that sets none has a `render` of its own or lives on defaults, so there is no value to tell.
 */
export function PropsTable({ rows }: { readonly rows: readonly PropRow[] }): ReactElement {
  const [all, setAll] = useState(false);
  const set = rows.filter(({ value }) => value !== undefined).length;
  const isWhole = all || rows.length <= longTable;
  const shown = isWhole ? rows : rows.slice(0, Math.max(set, firstRows));
  return (
    <>
      <table className="props-table">
        <thead>
          <tr>
            <th scope="col">Prop</th>
            {set === 0 ? null : <th scope="col">In this story</th>}
            <th scope="col">About</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <Row key={row.name} row={row} hasValue={set > 0} />
          ))}
        </tbody>
      </table>
      {shown.length === rows.length ? null : (
        <Button
          size="small"
          className="props-more"
          onClick={() => {
            setAll(true);
          }}
        >
          Show all {rows.length} props
        </Button>
      )}
    </>
  );
}
