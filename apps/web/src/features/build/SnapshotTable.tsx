import type { Snapshot } from '@targus/core/browser';
import { type ReactElement, useRef, useState } from 'react';

import { CaretIcon } from '../../components/icons.tsx';
import { PathText } from '../../components/PathText.tsx';
import { matchesFilter, type SnapshotFilter } from './filters.ts';
import { LazyRows } from './LazyRows.tsx';
import { NothingHere } from './NothingHere.tsx';
import { ReviewButtons } from './ReviewButtons.tsx';
import { ReviewProgress } from './ReviewProgress.tsx';
import { groupByTitle, type SnapshotGroup } from './stories.ts';
import { SkippedNote } from './SkippedNote.tsx';
import { StoryRow, VariantsRow } from './StoryRows.tsx';
import { rowChunks, type RowChunk } from './table-rows.ts';
import { useReturnToRow } from './useReturnToRow.ts';
import { type TableReview, useTableReview } from './useTableReview.ts';
import './SnapshotTable.css';

export interface SnapshotTableProps {
  readonly buildId: string;
  /** Every snapshot of the build, in its order. */
  readonly snapshots: readonly Snapshot[];
  /** The ones that match the filter and the search. */
  readonly shown: readonly Snapshot[];
  readonly filter: SnapshotFilter;
  readonly query: string;
}

interface GroupProps {
  readonly group: SnapshotGroup;
  readonly chunks: readonly RowChunk[];
  readonly buildId: string;
  readonly filter: SnapshotFilter;
  readonly review: TableReview;
  /** The row to go to, which has to be there whether or not it is near the window. */
  readonly target: string | undefined;
}

function Chunk({
  chunk,
  target,
  ...rest
}: { chunk: RowChunk } & Omit<GroupProps, 'chunks' | 'group'>) {
  const hasTarget = chunk.rows.some((row) => row.kind === 'snapshot' && row.snapshot.id === target);
  return (
    <LazyRows count={chunk.rows.length} eager={chunk.nearTop || hasTarget}>
      {() =>
        chunk.rows.map((row) =>
          row.kind === 'variants' ? (
            <VariantsRow key={row.key} variants={row.variants} review={rest.review} />
          ) : (
            <StoryRow key={row.key} snapshot={row.snapshot} underStory={row.underStory} {...rest} />
          ),
        )
      }
    </LazyRows>
  );
}

function Group({ group, chunks, ...rest }: GroupProps): ReactElement {
  const [open, setOpen] = useState(true);
  const unreviewed = group.snapshots.filter((snapshot) => matchesFilter(snapshot, 'unreviewed'));
  return (
    <tbody aria-label={group.title}>
      <tr className="group-row">
        <td colSpan={2}>
          <button
            type="button"
            className={open ? 'group-toggle open' : 'group-toggle'}
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
            }}
          >
            <CaretIcon />
            <span className="group-title">
              <PathText text={group.title} />
            </span>
            <span className="lighter group-count">· {group.snapshots.length}</span>
          </button>
          <ReviewProgress snapshots={group.snapshots} compact />
        </td>
        <td className="actions-cell">
          {unreviewed.length > 0 ? (
            <ReviewButtons snapshots={unreviewed} name={group.title} review={rest.review} counted />
          ) : null}
        </td>
      </tr>
      {open ? chunks.map((chunk) => <Chunk key={chunk.key} chunk={chunk} {...rest} />) : null}
    </tbody>
  );
}

/** "Changes | Status | Actions": component rows with their stories indented under them. */
export function SnapshotTable(props: SnapshotTableProps): ReactElement {
  const { buildId, snapshots, shown, filter, query } = props;
  const region = useRef<HTMLDivElement>(null);
  const review = useTableReview(buildId, shown, region);
  const target = useReturnToRow(snapshots, shown);
  const groups = groupByTitle(shown);
  const chunks = rowChunks(groups);
  return (
    <div ref={region} className="snapshots" role="region" aria-label="Snapshots" tabIndex={-1}>
      {review.skipped ? (
        <p className="filter-note">
          <SkippedNote {...review.skipped} />
        </p>
      ) : null}
      {shown.length === 0 ? (
        <NothingHere buildId={buildId} snapshots={snapshots} filter={filter} query={query} />
      ) : (
        <table className="snap-table">
          <thead>
            <tr>
              <th>Changes</th>
              <th className="status-column">Status</th>
              <th className="actions-cell">Actions</th>
            </tr>
          </thead>
          {groups.map((group, index) => (
            <Group
              key={group.title}
              group={group}
              chunks={chunks[index] ?? []}
              buildId={buildId}
              filter={filter}
              review={review}
              target={target}
            />
          ))}
        </table>
      )}
    </div>
  );
}
