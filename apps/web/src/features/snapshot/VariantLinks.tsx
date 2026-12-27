import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import { type ReactElement, useEffect, useRef } from 'react';

import { variantLabel } from '../../components/variant-label.ts';
import type { SnapshotFilter } from '../build/index.ts';

/** Scrolls the row, where it is too long for a phone, to the variant on screen. */
function useCurrentInSight(currentId: string) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const link = row.current?.querySelector('[aria-current]')?.getBoundingClientRect();
    if (!row.current || !link) return;
    // Not `scrollIntoView`, which could scroll the page as well.
    const { left, width } = row.current.getBoundingClientRect();
    row.current.scrollLeft += link.left + link.width / 2 - (left + width / 2);
  }, [currentId]);
  return row;
}

/** The other captures of the same story in this build (dark, larger text), when it has several. */
export function VariantLinks(props: {
  readonly snapshots: readonly Snapshot[];
  readonly snapshot: Snapshot;
  readonly filter: SnapshotFilter;
}): ReactElement | null {
  const { snapshot, filter } = props;
  const row = useCurrentInSight(snapshot.id);
  const variants = props.snapshots.filter(({ storyId }) => storyId === snapshot.storyId);
  if (variants.length < 2) return null;
  return (
    <nav ref={row} className="variant-links" aria-label="Variants">
      <span className="variant-label lighter">Variants</span>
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
