import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { variantLabel } from '../../components/variant-label.ts';
import type { SnapshotFilter } from '../build/index.ts';

/** The other captures of the same story in this build (dark, larger text), when it has several. */
export function VariantLinks(props: {
  readonly snapshots: readonly Snapshot[];
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter;
}): ReactElement | null {
  const { snapshot, filter } = props;
  const variants = props.snapshots.filter(({ storyId }) => storyId === snapshot.storyId);
  if (variants.length < 2) return null;
  return (
    <nav className="variant-links" aria-label="Variants">
      <span className="lighter">Variants</span>
      {variants.map(({ id, buildId, variant }) => (
        <Link
          key={id}
          to="/builds/$buildId/snapshots/$snapshotId"
          params={{ buildId, snapshotId: id }}
          search={{ filter }}
          className="variant-link"
          aria-current={id === snapshot.id ? 'page' : undefined}
        >
          {variantLabel(variant)}
        </Link>
      ))}
    </nav>
  );
}
