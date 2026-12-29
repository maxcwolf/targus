import type { Snapshot } from '@targus/core/browser';

import { groupByStory, type SnapshotGroup } from './stories.ts';

type TableRow =
  | {
      readonly kind: 'variants';
      readonly key: string;
      readonly variants: readonly [Snapshot, ...Snapshot[]];
    }
  | {
      readonly kind: 'snapshot';
      readonly key: string;
      readonly snapshot: Snapshot;
      readonly underStory: boolean;
    };

/** Rows of one component that are rendered together. */
export interface RowChunk {
  readonly key: number;
  readonly rows: readonly TableRow[];
  /** Among the first rows of the table, which are on screen when the page opens. */
  readonly nearTop: boolean;
}

const chunkSize = 40;

/** A component's rows: one per snapshot, under a row for the story when it has several variants. */
function rowsOf(group: SnapshotGroup): TableRow[] {
  return groupByStory(group.snapshots).flatMap((variants) => {
    const underStory = variants.length > 1;
    const rows = variants.map((snapshot) => ({
      kind: 'snapshot' as const,
      key: snapshot.id,
      snapshot,
      underStory,
    }));
    const [first, ...others] = variants;
    if (!first || !underStory) return rows;
    return [
      { kind: 'variants' as const, key: first.storyId, variants: [first, ...others] },
      ...rows,
    ];
  });
}

/** The rows of every component, in chunks. */
export function rowChunks(groups: readonly SnapshotGroup[]): RowChunk[][] {
  let above = 0;
  return groups.map((group) => {
    const rows = rowsOf(group);
    const chunks: RowChunk[] = [];
    for (let start = 0; start < rows.length; start += chunkSize) {
      const chunk = rows.slice(start, start + chunkSize);
      chunks.push({ key: start, rows: chunk, nearTop: above < chunkSize });
      above += chunk.length;
    }
    return chunks;
  });
}
