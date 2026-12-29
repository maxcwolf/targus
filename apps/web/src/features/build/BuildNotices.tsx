import { Link } from '@tanstack/react-router';
import type { Build, GetBuildResponse, ProjectSummary, Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { plural } from '../../components/format.ts';
import { GuideLink } from '../../components/GuideLink.tsx';
import { unconfirmedRemovals } from './removals.ts';
import { useBaseline } from './useBaseline.ts';

function NewerBuild({ newer }: { readonly newer: GetBuildResponse['newerBuild'] }) {
  if (!newer) return null;
  return (
    <Banner
      role="status"
      action={
        <Link
          to="/builds/$buildId"
          params={{ buildId: newer.id }}
          className={buttonClass({ size: 'small' })}
        >
          Open build {newer.number}
        </Link>
      }
    >
      <strong>Build {newer.number} is newer.</strong> It is the one to review.
    </Banner>
  );
}

/**
 * Said of a build compared with an earlier one of its own pull request, which only happens when the
 * commit the branch started from, and those before it, were never built (ADR 0056).
 */
function OwnBaselineNotice({ build }: { readonly build: Build }): ReactElement | null {
  const baseline = useBaseline(build.baselineBuildId)?.build;
  if (build.prNumber === null || baseline?.prNumber !== build.prNumber) return null;
  return (
    <Banner>
      This build is compared with <strong>build {baseline.number} of the same pull request</strong>,
      since the commit the branch started from has no build. Update the branch from a commit that
      has one to see every change of the pull request.
    </Banner>
  );
}

/** What this build means for the next ones, when it is not simply compared with a baseline. */
function BaselineNotice(props: {
  readonly item: GetBuildResponse;
  readonly project: ProjectSummary | undefined;
}): ReactElement | null {
  const { build, summary } = props.item;
  if (summary.status === 'in_progress' || build.abandonedAt !== null) return null;
  if (build.firstBuild) {
    return (
      <Banner>
        This is the first build, so there was nothing to compare it with. Its stories are what the
        next builds are compared with; only what looks different then needs a review.
      </Banner>
    );
  }
  if (build.baselineBuildId !== null) return <OwnBaselineNotice build={build} />;
  if (build.trigger !== 'pr') return null;
  return (
    <Banner>
      <strong>This build has no baseline</strong>, so every story in it is new. No build that could
      be one was found on the commit the branch started from. Have CI run targus on{' '}
      <span className="mono">{props.project?.defaultBranch ?? 'the default branch'}</span> as well,
      then update the branch from it: from then on only what changed needs a review.
    </Banner>
  );
}

/** Said of an old build whose snapshots are not all there any more (ADR 0060). */
function PrunedNotice({ build, counts }: GetBuildResponse): ReactElement | null {
  if (build.prunedAt === null) return null;
  const deleted = counts.unchanged + counts.skipped;
  return (
    <Banner>
      <strong>This build is old</strong>, so its unchanged stories ({deleted}) are no longer kept.
      What changed in it is still here.
    </Banner>
  );
}

/**
 * A build that lost most of its stories waits for a reviewer, since more often than not the run
 * stopped early (ADR 0056).
 */
function RemovalNotice({ snapshots }: { readonly snapshots: readonly Snapshot[] }) {
  const missing = unconfirmedRemovals(snapshots).length;
  if (missing === 0) return null;
  const before = snapshots.filter((snapshot) => snapshot.baselineHash !== null).length;
  return (
    <Banner tone="warning">
      <strong>
        {missing} of {plural(before, 'snapshot')} are missing from this build.
      </strong>{' '}
      If the run stopped early, run it again. Approve only if the stories were deleted: that takes
      them out of the baseline.
    </Banner>
  );
}

/** The address of a guide that a reason ends with in the terminal; the notice has a link instead. */
const guideAddress = / \(https?:[^\s)]+\)/g;

/** Said of a build whose tall stories may lack all but their first screen, unmarked (ADR 0071). */
function NotMeasuredNotice({ reason }: { readonly reason: string | null }): ReactElement | null {
  if (reason === null) return null;
  return (
    <Banner tone="warning">
      <strong>Stories taller than the screen are cut off in this build.</strong> targus could not
      measure the app, and the run said: {reason.replace(guideAddress, '')}. The guide has more
      about <GuideLink page="prepare-your-app.md#long-screens">long screens</GuideLink>.
    </Banner>
  );
}

/** Reading the build makes the API try again, so the notice goes once that worked (ADR 0059). */
function OutdatedCheck({ outdated }: { readonly outdated: boolean }): ReactElement | null {
  if (!outdated) return null;
  return (
    <Banner role="status">
      <strong>GitHub does not show the latest state of this build yet.</strong> targus keeps trying
      while this page is open.
    </Banner>
  );
}

/** What to know about a build before reviewing it, above its header. */
export function BuildNotices(props: {
  readonly item: GetBuildResponse;
  readonly project: ProjectSummary | undefined;
  readonly snapshots: readonly Snapshot[];
}): ReactElement {
  return (
    <>
      <NewerBuild newer={props.item.newerBuild} />
      <OutdatedCheck outdated={props.item.checkOutdated ?? false} />
      <BaselineNotice {...props} />
      <NotMeasuredNotice reason={props.item.build.notMeasured} />
      <PrunedNotice {...props.item} />
      <RemovalNotice snapshots={props.snapshots} />
    </>
  );
}
