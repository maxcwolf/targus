import {
  BuildStories,
  maxDisplayValueLength,
  maxDocumentedProps,
  shortened,
  StoryDetails,
  type ComponentDoc,
  type Prop,
  type StorybookChannel,
  type StoryIndexEntry,
} from '@targus/core';

import { playError } from './play-error.ts';

/** What matters here of a capture: what the story threw, if it did. */
interface Outcome {
  readonly error: string | null;
}

/** How the play function went in the captures of a story, which may have several variants. */
function playOf(hasPlay: boolean, results: readonly Outcome[]): StoryDetails['play'] {
  if (!hasPlay) return 'none';
  if (results.some(({ error }) => error?.startsWith(playError) === true)) return 'failed';
  return results.some(({ error }) => error === null) ? 'passed' : 'none';
}

/**
 * The details of the story that was just captured, as a document of one story, or null when
 * Storybook did not say or they cannot be read: they never fail a capture. `sourcePath` is the
 * path in Storybook's index, relative to the folder it was bundled in, which `targus run` turns
 * into the one in the repository.
 */
export async function describeCaptured(
  channel: StorybookChannel,
  story: StoryIndexEntry,
  results: readonly Outcome[],
): Promise<BuildStories | null> {
  const reported = await channel.describeStory?.(story.id).catch(() => null);
  if (reported == null) return null;
  const { component, description, args, hasPlay } = reported;
  const title = shortened(story.title, maxDisplayValueLength);
  const sourcePath = StoryDetails.shape.sourcePath.safeParse(story.importPath).data ?? null;
  const details = { title, sourcePath, description, args, play: playOf(hasPlay, results) };
  const parsed = BuildStories.safeParse({
    version: 1,
    components: { [title]: component },
    stories: { [story.id]: details },
  });
  return parsed.data ?? null;
}

/** `first`, with what it does not say taken from `second`. */
const mergeProp = (first: Prop, second: Prop): Prop => ({
  ...first,
  type: first.type ?? second.type,
  required: first.required || second.required,
  description: first.description ?? second.description,
  defaultValue: first.defaultValue ?? second.defaultValue,
  control: first.control ?? second.control,
  options: first.options ?? second.options,
});

/**
 * What two stories say of their component. Without docgen Storybook knows only the props that a
 * story sets or documents itself, so each story may know of others.
 */
function mergeComponent(first: ComponentDoc, second: ComponentDoc): ComponentDoc {
  const props = new Map(first.props.map((prop) => [prop.name, prop]));
  for (const prop of second.props) {
    const known = props.get(prop.name);
    props.set(prop.name, known === undefined ? prop : mergeProp(known, prop));
  }
  return {
    description: first.description ?? second.description,
    props: [...props.values()].slice(0, maxDocumentedProps),
  };
}

/** One document of several, in their order. A story that two of them have is the first's. */
export function mergeDetails(parts: readonly (BuildStories | null | undefined)[]): BuildStories {
  const components = new Map<string, BuildStories['components'][string]>();
  const stories = new Map<string, StoryDetails>();
  for (const part of parts) {
    for (const [title, component] of Object.entries(part?.components ?? {})) {
      const known = components.get(title);
      components.set(title, known === undefined ? component : mergeComponent(known, component));
    }
    for (const [id, story] of Object.entries(part?.stories ?? {})) {
      if (!stories.has(id)) stories.set(id, story);
    }
  }
  return {
    version: 1,
    components: Object.fromEntries(components),
    stories: Object.fromEntries(stories),
    thumbnails: {},
  };
}
