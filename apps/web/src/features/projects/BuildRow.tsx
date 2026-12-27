import { Link } from '@tanstack/react-router';
import type { BuildWithSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { BetaBadge } from '../../components/Badges.tsx';
import {
  commitUrl,
  formatDateTime,
  platformLabel,
  pullRequestUrl,
  shortSha,
} from '../../components/format.ts';
import { PlatformIcon } from '../../components/PlatformIcon.tsx';
import { StatusChip } from '../../components/StatusChip.tsx';
import { StatusCircle } from '../../components/StatusCircle.tsx';
import { BuildCounts } from './BuildCounts.tsx';

interface BuildRowProps {
  readonly item: BuildWithSummary;
  readonly repo: string;
}

/** Where the build came from: its branch, pull request and commit. */
function Source({ item, repo }: BuildRowProps): ReactElement {
  const { build } = item;
  return (
    <div className="build-source">
      <span className="mono build-branch" title={build.branch}>
        {build.branch}
      </span>
      <span className="subline">
        {build.prNumber === null ? null : (
          <>
            <a className="raised" href={pullRequestUrl(repo, build.prNumber)}>
              PR #{build.prNumber}
            </a>
            <span className="dot-sep">·</span>
          </>
        )}
        <a className="mono raised" href={commitUrl(repo, build.sha)}>
          {shortSha(build.sha)}
        </a>
      </span>
    </div>
  );
}

/** One build of the project's list. All of it opens the build but its two links to GitHub. */
export function BuildRow({ item, repo }: BuildRowProps): ReactElement {
  const { build, summary } = item;
  return (
    <li className="build-row">
      <StatusCircle status={summary.status} size={20} />
      <div className="build-main">
        <div className="build-title">
          <Link
            className="build-link stretched-link"
            to="/builds/$buildId"
            params={{ buildId: build.id }}
          >
            Build {build.number}
          </Link>
          <StatusChip status={summary.status} />
        </div>
        <span className="subline">{formatDateTime(build.createdAt)}</span>
      </div>
      <Source item={item} repo={repo} />
      <div className="build-platform">
        <PlatformIcon platform={build.platform} />
        <span>{platformLabel(build.platform)}</span>
        <BetaBadge platform={build.platform} />
        {build.target === '' ? null : <span className="pill">{build.target}</span>}
      </div>
      <BuildCounts item={item} />
    </li>
  );
}
