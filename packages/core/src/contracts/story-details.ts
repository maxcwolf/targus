import { z } from 'zod';

import { ImageHash } from './snapshot.ts';

// What the review UI says about a story beside its captures: the component's props, the story's
// args, where it is written and how its play function went. The CLI collects it while capturing
// and sends one document per build.

/** The longest value shown: args, defaults, types and names are cut to this by the CLI. */
export const maxDisplayValueLength = 300;
/** The longest description of a component, a prop or a story. */
export const maxDescriptionLength = 2000;
/** The most props of a component, and the most args of a story. */
export const maxDocumentedProps = 60;
/** The largest `BuildStories` document the server takes, as JSON. */
export const maxBuildStoriesBytes = 1024 * 1024;

const DisplayValue = z.string().max(maxDisplayValueLength);
const Description = z.string().max(maxDescriptionLength);

/** One prop of a component, from the story's `argTypes`. */
export const Prop = z.object({
  name: DisplayValue.min(1),
  type: DisplayValue.nullable(),
  required: z.boolean().default(false),
  description: Description.nullable(),
  defaultValue: DisplayValue.nullable(),
  control: DisplayValue.nullable(),
  /** The values a prop with a fixed set of them takes. */
  options: z.array(DisplayValue).max(maxDocumentedProps).optional(),
});
export type Prop = z.infer<typeof Prop>;

/** A component's description and props, once for all of its stories. */
export const ComponentDoc = z.object({
  description: Description.nullable(),
  props: z.array(Prop).max(maxDocumentedProps),
});
export type ComponentDoc = z.infer<typeof ComponentDoc>;

export const StoryDetails = z.object({
  /** The component title, which is its key in `BuildStories.components`. */
  title: DisplayValue.min(1),
  /** The story file, relative to the root of the repository; null when it is not known. */
  sourcePath: z.string().min(1).max(512).nullable(),
  description: Description.nullable(),
  args: z
    .array(z.object({ name: DisplayValue.min(1), value: DisplayValue }))
    .max(maxDocumentedProps),
  /** How the story's play function went; `none` when it has none, or failed before it ran. */
  play: z.enum(['none', 'passed', 'failed']),
});
export type StoryDetails = z.infer<typeof StoryDetails>;

/** `PUT` and `GET /api/builds/:id/stories`: the details of every story of one build. */
export const BuildStories = z.object({
  version: z.literal(1),
  components: z.record(z.string().min(1), ComponentDoc),
  stories: z.record(z.string().min(1), StoryDetails),
  /** The small version of a capture, by the hash of the capture; each is an uploaded image. */
  thumbnails: z.record(ImageHash, ImageHash).default({}),
});
export type BuildStories = z.infer<typeof BuildStories>;
