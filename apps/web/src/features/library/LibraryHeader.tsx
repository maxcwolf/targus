import { Link, useNavigate } from '@tanstack/react-router';
import type { Build, Platform, ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import {
  commitUrl,
  deviceLabel,
  formatDateTime,
  platformLabel,
  shortSha,
} from '../../components/format.ts';
import { Tabs } from '../../components/Tabs.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { librarySearch } from './stories.ts';

export interface PlatformSwitchProps {
  readonly place: LibraryPlace;
  /** Every platform with a library, in the order the API lists them. */
  readonly platforms: readonly Platform[];
  readonly current: Platform | null;
  /** The story open now, which stays open on the other platform; undefined for the overview. */
  readonly story: string | undefined;
}

/**
 * Switches the library between the platforms that have one (ADR 0036), through `?platform=`.
 * Nothing to switch with a single platform, so it renders nothing then.
 */
export function PlatformSwitch(props: PlatformSwitchProps): ReactElement | null {
  const { place, platforms, current, story } = props;
  const navigate = useNavigate();
  if (platforms.length < 2 || current === null) return null;
  return (
    <Tabs
      label="Platform"
      segmented
      items={platforms.map((platform) => ({ id: platform, label: platformLabel(platform) }))}
      active={current}
      onSelect={(platform) => {
        const { projectId, view } = place;
        const search = librarySearch({ story, platform, view });
        void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
      }}
    />
  );
}

/** Where the pictures come from: the build, its commit, and the device. */
export function LibraryBuild(props: {
  readonly project: ProjectSummary;
  readonly build: Build;
}): ReactElement {
  const { project, build } = props;
  return (
    <>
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
    </>
  );
}
