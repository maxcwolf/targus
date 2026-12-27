import { useNavigate, useRouter } from '@tanstack/react-router';
import {
  type Build,
  type GetLibraryResponse,
  Platform,
  type ProjectSummary,
} from '@targus/core/browser';
import type { ReactElement } from 'react';

import { useIsPhone } from '../../components/breakpoints.ts';
import { CopyButton } from '../../components/CopyButton.tsx';
import { formatDateTime, platformLabel, shortSha } from '../../components/format.ts';
import { LinkIcon } from '../../components/icons.tsx';
import { Select, type SelectOption, type SelectProps } from '../../components/Select.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import type { PublishedStorybook } from '../storybook/index.ts';
import type { LibraryPlace } from './LibraryLink.tsx';
import { type LibrarySearch, librarySearch } from './stories.ts';
import './LibraryBar.css';

export interface LibraryBarProps {
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  readonly place: LibraryPlace;
  /** The `?story=` of what is on screen, which stays whatever is picked. */
  readonly story: string | undefined;
  /** The published Storybook on screen, or that would be if the live view was. */
  readonly storybook: PublishedStorybook | undefined;
  /** What was just picked is on its way: `library`, or `storybook`, is not yet that of `place`. */
  readonly loading: boolean;
}

type SearchChange = { readonly [Key in keyof LibrarySearch]: LibrarySearch[Key] | undefined };

/** Which library is on screen, whether the address names it, or leaves it to the server. */
interface Shown {
  readonly branch: string;
  readonly platform: Platform | null;
  readonly target: string;
}

function shownIn({ project, library, place }: LibraryBarProps): Shown {
  const { build, platform, target } = library;
  const branch = place.build === undefined ? place.branch : build?.branch;
  return {
    branch: branch ?? project.defaultBranch,
    platform: place.platform ?? platform,
    target: place.target ?? target,
  };
}

/**
 * Goes to another library with the story and the view that are open. From one build that is the
 * library of its branch, on the same platform and target.
 */
function useGo(props: LibraryBarProps, shown: Shown): (change: SearchChange) => void {
  const navigate = useNavigate();
  const { project, place, story } = props;
  const { projectId, view, sha } = place;
  const isBuild = place.build !== undefined;
  const from = isBuild ? { platform: shown.platform ?? undefined, target: shown.target } : place;
  return (change) => {
    const branch = shown.branch === project.defaultBranch ? undefined : shown.branch;
    const { platform, target } = from;
    // The commit of a Storybook says nothing about another build or branch.
    const kept = { story, view, platform, target, branch, sha: isBuild ? undefined : sha };
    const search = librarySearch({ ...kept, ...change });
    void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
  };
}

/** The default branch first, then those built last; the one on screen may be too old for the list. */
function branchOptions(shown: Shown, defaultBranch: string, branches: readonly string[]) {
  const all = new Set([defaultBranch, ...branches, shown.branch]);
  return [...all].map((branch) => ({ id: branch, label: branch }));
}

const buildLabel = ({ number, sha, createdAt }: Build, note = ''): string =>
  `Build ${String(number)}${note} · ${shortSha(sha)} · ${formatDateTime(createdAt)}`;

/** Stands for no build in particular: what is accepted, or the newest build. */
const current = '';
/** Stands for a link to what is accepted as of one build. */
const acceptedThen = 'accepted';

/** What the address names besides the listed builds: one too old for them, or still running. */
function linkedOption({ library, place }: LibraryBarProps): SelectOption<string>[] {
  if (place.build === undefined) return [];
  const build = library.build?.id === place.build ? library.build : undefined;
  if (place.basis === 'accepted') {
    const label = `Accepted as of build ${build ? String(build.number) : '…'}`;
    return [{ id: acceptedThen, label }];
  }
  if (library.builds.some(({ id }) => id === place.build)) return [];
  return [{ id: place.build, label: build ? buildLabel(build) : 'Build …' }];
}

function buildOptions(props: LibraryBarProps, shown: Shown): SelectOption<string>[] {
  const { project, library, place } = props;
  // While another branch loads, the builds are still those of the one before.
  const builds = library.builds.filter(
    ({ branch, platform, target }) =>
      branch === shown.branch && platform === shown.platform && target === shown.target,
  );
  const isDefault = shown.branch === project.defaultBranch;
  const newest = isDefault ? undefined : builds[0];
  const first = newest ? buildLabel(newest, ' (newest)') : 'Newest build';
  // The newest is the first entry already, unless the address names it.
  const others = builds.filter(({ id }) => id !== newest?.id || id === place.build);
  return [
    { id: current, label: isDefault ? 'Accepted' : first },
    ...others.map((build) => ({ id: build.id, label: buildLabel(build) })),
    ...linkedOption(props),
  ];
}

/** One of a few: side by side, or as a list on a phone, where it shares the row of the branch. */
function Switch<Id extends string>(props: SelectProps<Id>): ReactElement {
  const { label, options, value, onSelect } = props;
  if (useIsPhone()) return <Select {...props} />;
  return <Tabs segmented items={options} active={value} {...{ label, onSelect }} />;
}

/** The platforms, and the targets of the one on screen, each when there is more than one. */
function ScopeTabs(props: {
  readonly library: GetLibraryResponse;
  readonly shown: Shown;
  readonly go: (change: SearchChange) => void;
}): ReactElement {
  const { library, shown, go } = props;
  // The address may ask for one that the branch has no build of: the way out is then the other one.
  const platforms = Platform.options.filter(
    (platform) => platform === shown.platform || library.platforms.includes(platform),
  );
  const targets = [...new Set([...library.targets, shown.target])].sort();
  return (
    <>
      {shown.platform !== null && platforms.length > 1 ? (
        <Switch
          label="Platform"
          options={platforms.map((id) => ({ id, label: platformLabel(id) }))}
          value={shown.platform}
          onSelect={(platform) => {
            go({ platform, target: undefined });
          }}
        />
      ) : null}
      {library.targets.length > 0 && targets.length > 1 ? (
        <Switch
          label="Target"
          className="target"
          options={targets.map((id) => ({ id, label: id === '' ? 'Standard' : id }))}
          value={shown.target}
          onSelect={(target) => {
            go({ target });
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Copies a link to what is on screen, which stays the same whatever is built or published later. What
 * is accepted as of a build changes only when that build itself is reviewed.
 */
function Permalink(props: LibraryBarProps & { readonly build: Build }): ReactElement {
  const { place, library, story, storybook, build } = props;
  const router = useRouter();
  const { projectId, view } = place;
  const basis = library.basis === 'accepted' ? library.basis : undefined;
  // A build goes with the Storybook of its commit; another one has to be named.
  const isOther = storybook !== undefined && storybook.sha !== build.sha;
  const named = isOther ? { branch: storybook.branch, sha: storybook.sha } : {};
  const { href } = router.buildLocation({
    to: '/projects/$projectId/library',
    params: { projectId },
    search: librarySearch({ story, view, build: build.id, basis, ...named }),
  });
  return (
    <CopyButton
      // Another link has not been copied yet.
      key={href}
      text={new URL(href, globalThis.location.origin).href}
      label="Copy permalink"
      tooltip={`A link to what ${basis ? 'is accepted as of' : 'was captured in'} build ${String(build.number)}`}
      busy={props.loading}
    >
      <LinkIcon /> <span className="permalink-text">Copy permalink</span>
    </CopyButton>
  );
}

/** Which library is on screen, and the way to another: a branch, one of its builds, a platform. */
export function LibraryBar(props: LibraryBarProps): ReactElement {
  const { project, library, place } = props;
  const shown = shownIn(props);
  const go = useGo(props, shown);
  return (
    <div className="library-bar">
      <Select
        label="Branch"
        options={branchOptions(shown, project.defaultBranch, library.branches)}
        value={shown.branch}
        onSelect={(branch) => {
          const isDefault = branch === project.defaultBranch;
          // The platform and target of a build are its own, and nobody asked for them.
          const { platform, target } = place;
          go({ branch: isDefault ? undefined : branch, platform, target, sha: undefined });
        }}
      />
      {shown.platform === null ? null : (
        <Select
          label="Build"
          options={buildOptions(props, shown)}
          value={place.basis === 'accepted' ? acceptedThen : (place.build ?? current)}
          onSelect={(build) => {
            go(build === current ? {} : { build, branch: undefined, sha: undefined });
          }}
        />
      )}
      <ScopeTabs library={library} shown={shown} go={go} />
      {library.build ? <Permalink {...props} build={library.build} /> : null}
    </div>
  );
}
