import { Link } from '@tanstack/react-router';
import type { BuildWithSummary, ProjectSummary } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import {
  deviceLabel,
  changeCount,
  commitUrl,
  formatDateTime,
  pullRequestUrl,
  shortSha,
  storyCount,
} from '../../components/format.ts';
import { StatusChip } from '../../components/StatusChip.tsx';
import { StatusCircle } from '../../components/StatusCircle.tsx';
import { summaryLine } from './summary.ts';
import { useBaseline } from './useBaseline.ts';
import './BuildHeader.css';

export interface BuildHeaderProps {
  readonly item: BuildWithSummary;
  readonly project: ProjectSummary | undefined;
}

function Stat({ value, caption }: { readonly value: number; readonly caption: string }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-caption">{caption}</span>
    </div>
  );
}

function InfoCell({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="info-cell">
      <span className="info-label">{label}</span>
      <span className="info-value">{children}</span>
    </div>
  );
}

/** "Build 11 (1234567)", as a link to it. */
function Baseline({ buildId }: { readonly buildId: string | null }): ReactNode {
  const baseline = useBaseline(buildId);
  if (baseline === null) return 'None';
  // Still loading, or it cannot be read; the build itself does not depend on it.
  if (baseline === undefined) return '…';
  const { id, number, sha } = baseline.build;
  return (
    <Link to="/builds/$buildId" params={{ buildId: id }}>
      Build {number} <span className="mono">({shortSha(sha)})</span>
    </Link>
  );
}

function InfoCard({ item, project }: BuildHeaderProps): ReactElement {
  const { build, counts } = item;
  const repo = project?.repo;
  return (
    <div className="card info-card">
      <InfoCell label="Stories">{storyCount(counts)}</InfoCell>
      <InfoCell label="Changes">{changeCount(counts)}</InfoCell>
      <InfoCell label="Device">{deviceLabel(build)}</InfoCell>
      <InfoCell label={build.prNumber === null ? 'Branch' : 'PR'}>
        {repo && build.prNumber !== null ? (
          <a href={pullRequestUrl(repo, build.prNumber)}>PR #{build.prNumber}</a>
        ) : null}
        <span className="mono">{build.branch}</span>
      </InfoCell>
      <InfoCell label="Commit">
        {repo ? (
          <a className="mono" href={commitUrl(repo, build.sha)}>
            {shortSha(build.sha)}
          </a>
        ) : (
          <span className="mono">{shortSha(build.sha)}</span>
        )}
        {build.ciUrl === null ? null : <a href={build.ciUrl}>CI job</a>}
      </InfoCell>
      <InfoCell label="Baseline">
        <Baseline buildId={build.baselineBuildId} />
      </InfoCell>
    </div>
  );
}

/** The state of the build in words; the stories that failed to render are one click away. */
function Summary({ item }: { readonly item: BuildWithSummary }): ReactElement {
  const { errors, text } = summaryLine(item);
  return (
    <p className="summary-line">
      {errors === null ? null : (
        <Link
          to="/builds/$buildId"
          params={{ buildId: item.build.id }}
          search={{ filter: 'error', q: undefined }}
          className="summary-errors"
        >
          {errors}
        </Link>
      )}
      {errors !== null && text !== '' ? ', ' : null}
      {text}
    </p>
  );
}

/** Status circle, build number, when and where it ran, the big stats, and the info card. */
export function BuildHeader({ item, project }: BuildHeaderProps): ReactElement {
  const { build, summary, counts } = item;
  return (
    <>
      <div className="build-header">
        <StatusCircle status={summary.status} size={44} />
        <div className="build-heading">
          <h1 className="build-number">
            Build {build.number} <StatusChip status={summary.status} />
          </h1>
          <p className="subline">
            Started {formatDateTime(build.createdAt)} · {deviceLabel(build)}
          </p>
          <Summary item={item} />
        </div>
        <div className="stats">
          <Stat value={changeCount(counts)} caption="Changes" />
          <Stat value={storyCount(counts)} caption="Stories" />
        </div>
      </div>
      <InfoCard item={item} project={project} />
    </>
  );
}
