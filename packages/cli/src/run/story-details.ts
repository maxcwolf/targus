import path from 'node:path';

import {
  isTargusError,
  maxBuildStoriesBytes,
  type BuildStories,
  type CreateBuildResponse,
} from '@targus/core';

import type { CaptureReport, CaptureResult } from '../capture/capture-stories.ts';
import { mergeDetails } from '../capture/story-details.ts';
import type { TargusApi } from './targus-api.ts';

/** What the commit of a build holds. */
export interface RepositoryFiles {
  /** The folder targus runs in, from the root of the repository: `apps/mobile/`, or `''`. */
  readonly folder: string;
  /** Every file, as a path from the root. */
  readonly files: readonly string[];
}

type Locate = (importPath: string) => string | null;

/**
 * Finds a story file in the repository. Storybook names it relative to the folder it was bundled in.
 * That is mostly the one targus runs in; from any other, such as the root in a job that only
 * publishes, it is the only file of the commit whose path ends that way.
 */
function locator({ folder, files }: RepositoryFiles): Locate {
  const all = new Set(files);
  const byName = new Map<string, string[]>();
  for (const file of files) {
    const name = path.posix.basename(file);
    const others = byName.get(name);
    if (others === undefined) byName.set(name, [file]);
    else others.push(file);
  }
  return (importPath) => {
    const here = path.posix.join(folder, importPath);
    if (all.has(here)) return here;
    const end = path.posix.normalize(importPath).replace(/^(\.\.\/)+/, '');
    const [found, another] = (byName.get(path.posix.basename(end)) ?? []).filter((file) =>
      `/${file}`.endsWith(`/${end}`),
    );
    return found === undefined || another !== undefined ? null : found;
  };
}

/**
 * The story files as paths in the repository, for a link to them at the commit of the build; null
 * for one that the commit does not have.
 */
export function locateSources(
  details: BuildStories,
  repository: RepositoryFiles | null,
): BuildStories {
  const locate: Locate = repository === null ? () => null : locator(repository);
  const stories = Object.entries(details.stories).map(([id, story]) => {
    const { sourcePath } = story;
    return [id, { ...story, sourcePath: sourcePath === null ? null : locate(sourcePath) }] as const;
  });
  return { ...details, stories: Object.fromEntries(stories) };
}

const every = <Value>(record: Readonly<Record<string, Value>>, change: Partial<Value>) =>
  Object.fromEntries(
    Object.entries(record).map(([name, value]) => [name, { ...value, ...change }]),
  );

/**
 * `details` as the server takes them: those of a very large Storybook go without the props of its
 * components, and then without the args of its stories. `left` says what is missing. Null when
 * they are too large all the same.
 */
export function fitDetails(
  details: BuildStories,
  maxBytes = maxBuildStoriesBytes,
): { readonly details: BuildStories; readonly left: string | null } | null {
  const noProps = { ...details, components: every(details.components, { props: [] }) };
  const noArgs = { ...noProps, stories: every(details.stories, { args: [] }) };
  const sizes = [
    { details, left: null },
    { details: noProps, left: 'the props' },
    { details: noArgs, left: 'the props and args' },
  ];
  return sizes.find((size) => Buffer.byteLength(JSON.stringify(size.details)) <= maxBytes) ?? null;
}

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export interface StoryDetailsInput {
  readonly api: Pick<TargusApi, 'getBuildStories' | 'putBuildStories'>;
  readonly report: Pick<CaptureReport, 'details' | 'skipped'> & {
    readonly stories: readonly Pick<CaptureResult, 'id' | 'error'>[];
  };
  readonly git: { readonly sha: string; readonly repository?: RepositoryFiles | null };
  readonly warn?: (message: string) => void;
}

/** What the baseline build knows of the stories this one left out, which look as they did there. */
async function detailsOfSkipped(
  { api, report, git, warn }: StoryDetailsInput,
  baselineBuildId: string | null,
): Promise<BuildStories | null> {
  const known = report.details?.stories ?? {};
  const missing = report.skipped.filter(({ storyId }) => !Object.hasOwn(known, storyId));
  if (missing.length === 0 || baselineBuildId === null) return null;
  const baseline = await api.getBuildStories(baselineBuildId).catch((error: unknown) => {
    if (!isTargusError(error) || error.code !== 'not_found') {
      warn?.(`warning: the props and args of the stories left out are missing: ${reasonOf(error)}`);
    }
    return null;
  });
  if (baseline === null) return null;
  const files = new Set(git.repository?.files);
  const stories = missing.flatMap(({ storyId }) => {
    const story = baseline.stories[storyId];
    if (story === undefined) return [];
    // The file may have moved since.
    const sourcePath = files.has(story.sourcePath ?? '') ? story.sourcePath : null;
    return [[storyId, { ...story, sourcePath }] as const];
  });
  const titles = new Set(stories.map(([, { title }]) => title));
  const components = Object.entries(baseline.components).filter(([title]) => titles.has(title));
  return {
    ...baseline,
    stories: Object.fromEntries(stories),
    components: Object.fromEntries(components),
  };
}

function warnOfLeft(left: string | null, warn: StoryDetailsInput['warn']): void {
  if (left === null) return;
  warn?.(`warning: the details of the stories are too large, so ${left} were left out`);
}

/** How many stories a warning names. */
const namedStories = 3;

/** The captured stories that Storybook said nothing of, though it did not fail to show them. */
function undescribed({ stories, details }: StoryDetailsInput['report']): string | null {
  if (details === undefined) return null;
  const captured = new Set(stories.filter(({ error }) => error === null).map(({ id }) => id));
  const unknown = [...captured].filter((id) => !Object.hasOwn(details.stories, id));
  if (unknown.length === 0) return null;
  const more = unknown.length - namedStories;
  const names = unknown.slice(0, namedStories).join(', ') + (more > 0 ? ` and ${more} more` : '');
  return `warning: Storybook did not say what these stories are made of: ${names}`;
}

/** Why no story has a link to its file, when Storybook named the files. */
function unlinked(
  captured: BuildStories,
  located: BuildStories,
  { sha, repository }: StoryDetailsInput['git'],
): string | null {
  const paths = (details: BuildStories): string[] =>
    Object.values(details.stories).flatMap(({ sourcePath }) => sourcePath ?? []);
  const [example] = paths(captured);
  if (example === undefined || paths(located).length > 0) return null;
  const commit = `commit ${sha.slice(0, 7)}`;
  const why =
    repository == null
      ? `git could not list the files of ${commit}`
      : `${commit} has none of them, such as ${example}`;
  return `warning: the stories have no link to their files: ${why}`;
}

/**
 * Store what is known of the stories, for the review UI to show beside their captures. The build
 * does not need it, so what goes wrong is a warning.
 */
export async function uploadStoryDetails(
  input: StoryDetailsInput,
  { build, baselineBuildId }: Pick<CreateBuildResponse, 'build' | 'baselineBuildId'>,
): Promise<void> {
  const { api, report, git, warn } = input;
  try {
    const captured = mergeDetails([report.details]);
    const own = locateSources(captured, git.repository ?? null);
    for (const gap of [undescribed(report), unlinked(captured, own, git)]) {
      if (gap !== null) warn?.(gap);
    }
    const all = mergeDetails([own, await detailsOfSkipped(input, baselineBuildId)]);
    if (Object.keys(all.stories).length === 0) return;
    const fitted = fitDetails(all);
    if (fitted === null) throw new Error('they are too large');
    await api.putBuildStories(build.id, fitted.details);
    warnOfLeft(fitted.left, warn);
  } catch (error) {
    warn?.(`warning: the props and args of the stories were not stored: ${reasonOf(error)}`);
  }
}
