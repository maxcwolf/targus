import { Link } from '@tanstack/react-router';
import type { GetBuildResponse, ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';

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
  if (build.baselineBuildId !== null || build.trigger !== 'pr') return null;
  return (
    <Banner>
      <strong>This build has no baseline</strong>, so every story in it is new. No build that could
      be one was found on the commit the branch started from. Have CI run targus on{' '}
      <span className="mono">{props.project?.defaultBranch ?? 'the default branch'}</span> as well,
      then update the branch from it: from then on only what changed needs a review.
    </Banner>
  );
}

/** What to know about a build before reviewing it, above its header. */
export function BuildNotices(props: {
  readonly item: GetBuildResponse;
  readonly project: ProjectSummary | undefined;
}): ReactElement {
  return (
    <>
      <NewerBuild newer={props.item.newerBuild} />
      <BaselineNotice {...props} />
    </>
  );
}
