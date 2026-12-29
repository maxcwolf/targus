import { Link } from '@tanstack/react-router';
import type { GetBuildResponse, ProjectSummary, Snapshot } from '@targus/core/browser';
import { Fragment, type ReactElement, type ReactNode } from 'react';

import { BetaBadge } from '../../components/Badges.tsx';
import { useIsPhone } from '../../components/breakpoints.ts';
import {
  deviceLabel,
  changeCount,
  commitUrl,
  formatDateTime,
  pullRequestUrl,
  shortSha,
  snapshotCount,
} from '../../components/format.ts';
import { StatusChip } from '../../components/StatusChip.tsx';
import { StatusCircle } from '../../components/StatusCircle.tsx';
import { BuildSiblings } from './BuildSiblings.tsx';
import { summaryLine } from './summary.ts';
import { useBaseline } from './useBaseline.ts';
import './BuildHeader.css';

export interface BuildHeaderProps {
  readonly item: GetBuildResponse;
  readonly project: ProjectSummary | undefined;
  readonly snapshots: readonly Snapshot[];
}

function Stat({ value, caption }: { readonly value: number; readonly caption: string }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-caption">{caption}</span>
    </div>
  );
}

function InfoCell(props: {
  readonly label: string;
  /** The counters over the table say it too, so a phone leaves the cell out. */
  readonly counted?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className={props.counted ? 'info-cell counted' : 'info-cell'}>
      <span className="info-label">{props.label}</span>
      <span className="info-value">{props.children}</span>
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

function InfoCard({ item, project }: Omit<BuildHeaderProps, 'snapshots'>): ReactElement {
  const { build, counts } = item;
  const repo = project?.repo;
  return (
    <div className="card info-card">
      <InfoCell label="Snapshots" counted>
        {snapshotCount(counts)}
      </InfoCell>
      <InfoCell label="Changes" counted>
        {changeCount(counts)}
      </InfoCell>
      <InfoCell label="Device">
        {deviceLabel(build)} <BetaBadge platform={build.platform} />
      </InfoCell>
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

/** The card, which a phone keeps folded: it would push the list of stories off the screen. */
function BuildFacts(props: Omit<BuildHeaderProps, 'snapshots'>): ReactElement {
  const { branch, prNumber, sha } = props.item.build;
  if (!useIsPhone()) return <InfoCard {...props} />;
  return (
    <details className="build-facts">
      <summary>
        {prNumber === null ? branch : `PR #${String(prNumber)}`} · {shortSha(sha)}
      </summary>
      <InfoCard {...props} />
    </details>
  );
}

/** The state of the build in words; what keeps its check red is one click away. */
function Summary({ item, snapshots }: BuildHeaderProps): ReactElement {
  const { links, text } = summaryLine(item, snapshots);
  return (
    <p className="summary-line">
      {links.map((link, index) => (
        <Fragment key={link.filter}>
          {index > 0 ? ', ' : null}
          <Link
            to="/builds/$buildId"
            params={{ buildId: item.build.id }}
            search={{ filter: link.filter, q: undefined }}
            className="summary-problem"
          >
            {link.text}
          </Link>
        </Fragment>
      ))}
      {links.length > 0 && text !== '' ? ', ' : null}
      {text}
    </p>
  );
}

/** Status circle, build number, when and where it ran, the big stats, and the info card. */
export function BuildHeader(props: BuildHeaderProps): ReactElement {
  const { item, project } = props;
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
          <Summary {...props} />
        </div>
        <div className="stats">
          <Stat value={changeCount(counts)} caption="Changes" />
          <Stat value={snapshotCount(counts)} caption="Snapshots" />
        </div>
      </div>
      <BuildSiblings item={item} />
      <BuildFacts item={item} project={project} />
    </>
  );
}
