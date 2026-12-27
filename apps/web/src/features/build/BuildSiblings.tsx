import { Link } from '@tanstack/react-router';
import type { GetBuildResponse } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { PlatformIcon } from '../../components/PlatformIcon.tsx';
import { otherBuilds } from './siblings.ts';
import './BuildSiblings.css';

/** Links to what the same commit has on other platforms and devices (ADR 0069). */
export function BuildSiblings(props: { readonly item: GetBuildResponse }): ReactElement | null {
  const others = otherBuilds(props.item);
  if (others.length === 0) return null;
  return (
    <nav className="siblings" aria-label="Other builds of this commit">
      {others.map(({ sibling, name, state }) => (
        <Link
          key={sibling.id}
          to="/builds/$buildId"
          params={{ buildId: sibling.id }}
          // What the link counts, also where the page would open on the stories that failed.
          search={sibling.pendingCount > 0 ? { filter: 'unreviewed' } : {}}
          className="sibling"
          data-status={sibling.status}
        >
          <PlatformIcon platform={sibling.platform} />
          {name} <span className="sibling-state">· {state}</span>
        </Link>
      ))}
    </nav>
  );
}
