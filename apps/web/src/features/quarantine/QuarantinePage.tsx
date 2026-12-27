import { Link } from '@tanstack/react-router';
import type { QuarantinedStory } from '@targus/core/browser';
import { type ReactElement, useEffect, useRef, useState } from 'react';

import { StateBadge } from '../../components/Badges.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { formatDateTime, platformLabel, quarantinedBy } from '../../components/format.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { fullStoryName } from '../build/index.ts';
import { ActionError, ErrorView, RefetchNotice } from '../errors/index.ts';
import { useProjects, useQuarantineList } from '../projects/index.ts';
import { Reason } from './Reason.tsx';
import { useSetQuarantine } from './useQuarantine.ts';
import { releaseLabel, variantNames } from './variants.ts';
import './quarantine.css';

/** The story, with its variant when only that one is quarantined. */
function nameOf({ variants, ...story }: QuarantinedStory): string {
  const [variant = 'default', ...others] = variants;
  return fullStoryName({ ...story, variant: others.length > 0 ? 'default' : variant });
}

/** When the story last gave trouble, and in which target. One that was only ever `new` never did. */
function Latest({ latest }: Pick<QuarantinedStory, 'latest'>): ReactElement {
  const { build, state } = latest;
  const target = build.target === '' ? '' : ` (${build.target})`;
  const where = `in build ${String(build.number)}${target} on ${formatDateTime(build.createdAt)}`;
  if (state === 'new') return <>Has not differed since it was new {where}</>;
  return (
    <>
      Last differed {where} <StateBadge state={state} />
    </>
  );
}

function StoryRow(props: {
  readonly projectId: string;
  readonly story: QuarantinedStory;
  readonly onReleased: (name: string) => void;
}): ReactElement {
  const { projectId, story, onReleased } = props;
  const { platform, variants, quarantine, latest } = story;
  const { build, snapshotId } = latest;
  const name = nameOf(story);
  const target = { projectId, buildId: build.id, snapshotId, storyId: story.storyId };
  const release = useSetQuarantine(target, () => {
    onReleased(name);
  });
  return (
    <li className="quarantine-row">
      <div className="quarantine-about">
        <p>
          <Link
            to="/builds/$buildId/snapshots/$snapshotId"
            params={{ buildId: build.id, snapshotId }}
            search={{ filter: 'all' }}
            className="quarantine-name"
          >
            {name}
          </Link>{' '}
          <span className="pill">{platformLabel(platform)}</span>
        </p>
        <Reason reason={quarantine.reason} />
        <p className="quarantine-dates">{quarantinedBy(quarantine)}</p>
        {variants.length === 1 ? null : (
          <p className="quarantine-dates">Variants: {variantNames(variants)}</p>
        )}
        <p className="quarantine-dates">
          <Latest latest={latest} />
        </p>
        <ActionError what="Could not release the story" error={release.error} />
      </div>
      <ConfirmButton
        label="Release"
        confirmLabel={releaseLabel(variants)}
        tooltip="Let it decide checks again"
        variant="secondary"
        busy={release.isPending}
        onConfirm={() => {
          release.mutate(null);
        }}
      />
    </li>
  );
}

function StoryList(props: {
  readonly projectId: string;
  readonly stories: readonly QuarantinedStory[];
  readonly onReleased: (name: string) => void;
}): ReactElement {
  const { projectId, stories, onReleased } = props;
  if (stories.length === 0) {
    return (
      <div className="card">
        <EmptyState title="No quarantined stories">
          <p>When a story is flaky, open one of its snapshots and quarantine it there.</p>
        </EmptyState>
      </div>
    );
  }
  return (
    <ul className="card quarantine-list" aria-label="Quarantined stories">
      {stories.map((story) => (
        <StoryRow
          key={`${story.platform} ${story.storyId} ${story.quarantine.at}`}
          {...{ projectId, story, onReleased }}
        />
      ))}
    </ul>
  );
}

/** `/projects/$projectId/quarantine`: the project's quarantined stories, the last one first. */
export function QuarantinePage({ projectId }: { readonly projectId: string }): ReactElement {
  const list = useQuarantineList(projectId);
  const project = useProjects().data?.projects.find(({ id }) => id === projectId);
  const heading = useRef<HTMLHeadingElement>(null);
  const [released, setReleased] = useState<string | null>(null);
  // The button that was pressed is gone with the story's row.
  useEffect(() => {
    if (released !== null) heading.current?.focus();
  }, [released]);
  if (list.isPending) return <Skeleton label="Loading quarantined stories…" rows={6} />;
  if (list.isLoadingError) return <ErrorView error={list.error} missing="project" />;
  return (
    <section>
      <PageTitle parts={['Quarantine', project?.name]} />
      <RefetchNotice error={list.error} />
      <header className="page-header">
        <h1 ref={heading} tabIndex={-1} className="page-title">
          Quarantine
        </h1>
        <p className="muted">
          These stories are still captured and shown, but their changes and errors do not hold
          checks back. Release a story once it is steady again.
        </p>
      </header>
      <p role="status" className="quarantine-notice">
        {released === null ? '' : `${released} is released.`}
      </p>
      <StoryList projectId={projectId} stories={list.data.stories} onReleased={setReleased} />
    </section>
  );
}
