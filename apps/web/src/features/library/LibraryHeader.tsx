import { Link } from '@tanstack/react-router';
import type { Build, LibraryBasis, ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { BetaBadge } from '../../components/Badges.tsx';
import { commitUrl, deviceLabel, formatDateTime, shortSha } from '../../components/format.ts';

/** Whether these are the pictures somebody accepted, or simply what the build captured. */
const basisLabels: Record<LibraryBasis, string> = {
  accepted: 'Accepted pictures',
  captured: 'As captured',
};

/** Where the captures come from: the build, its commit, and the device. */
export function LibraryBuild(props: {
  readonly project: ProjectSummary;
  readonly basis: LibraryBasis;
  readonly build: Build;
}): ReactElement {
  const { project, basis, build } = props;
  return (
    <>
      <strong>{basisLabels[basis]}</strong>
      <span className="dot-sep">·</span>
      {basis === 'accepted' ? <span>as of</span> : null}
      <Link to="/builds/$buildId" params={{ buildId: build.id }} search={{ filter: 'all' }}>
        Build {build.number}
      </Link>
      <span>on</span>
      <span className="mono">{build.branch}</span>
      <span className="dot-sep">·</span>
      <a className="mono" href={commitUrl(project.repo, build.sha)}>
        {shortSha(build.sha)}
      </a>
      <span className="dot-sep">·</span>
      <span>{formatDateTime(build.createdAt)}</span>
      <span className="dot-sep">·</span>
      <span>{deviceLabel(build)}</span>
      <BetaBadge platform={build.platform} />
    </>
  );
}
