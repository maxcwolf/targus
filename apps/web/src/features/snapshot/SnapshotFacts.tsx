import { Link } from '@tanstack/react-router';
import type { Build, Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { formatPercent, plural, shortSha } from '../../components/format.ts';
import type { Baseline } from '../build/index.ts';

const numbers = new Intl.NumberFormat();

/** "1,204 pixels (0.41%)", or only the share when the CLI did not send the number. */
function differenceText({ diffPixels, diffRatio }: Snapshot): string | null {
  if (diffRatio === null) return null;
  if (diffPixels === null) return `${formatPercent(diffRatio)} of the pixels`;
  const noun = diffPixels === 1 ? 'pixel' : 'pixels';
  return `${numbers.format(diffPixels)} ${noun} (${formatPercent(diffRatio)})`;
}

function BaselineFact(props: { readonly build: Build; readonly baseline: Baseline }): ReactElement {
  const { build, baseline } = props;
  if (baseline === undefined) return <>Compared with the baseline build</>;
  if (baseline !== null) {
    return (
      <>
        Compared with{' '}
        <Link
          to="/builds/$buildId"
          params={{ buildId: baseline.build.id }}
          search={{ filter: 'all' }}
        >
          build {baseline.build.number} ({shortSha(baseline.build.sha)})
        </Link>
      </>
    );
  }
  return (
    <>
      {build.firstBuild
        ? 'No baseline: this is the first build, whose stories become the baseline'
        : 'No baseline: no accepted build was found on the commit this build started from'}
    </>
  );
}

/** What was compared with what, and how much of it differs. */
export function SnapshotFacts(props: {
  readonly build: Build;
  readonly snapshot: Snapshot;
  readonly baseline: Baseline;
}): ReactElement {
  const { build, snapshot, baseline } = props;
  const difference = differenceText(snapshot);
  const ignored = snapshot.ignoredRegions.length;
  return (
    <section className="snapshot-facts" aria-label="Comparison">
      <p className="section-label">Baseline</p>
      <p className="muted">
        <BaselineFact build={build} baseline={baseline} />
      </p>
      {difference === null ? null : <p className="muted">Difference: {difference}</p>}
      {ignored === 0 ? null : (
        <p className="muted">
          The diff leaves out {plural(ignored, 'area')}, hatched in the images above.
        </p>
      )}
    </section>
  );
}
