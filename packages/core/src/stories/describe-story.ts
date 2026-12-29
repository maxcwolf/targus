import {
  type ComponentDoc,
  maxDescriptionLength,
  maxDisplayValueLength,
  maxDocumentedProps,
  type Prop,
  type StoryDetails,
} from '../contracts/story-details.ts';
import { shortened } from '../contracts/text.ts';
import { displayValue } from './display-value.ts';
import { property, resolveTelejson } from './telejson.ts';

/** What Storybook says of a story once it is prepared, on its channel or in its story store. */
export interface StoryDescription {
  readonly component: ComponentDoc;
  /** The description of the story itself. */
  readonly description: string | null;
  readonly args: StoryDetails['args'];
}

/** Reads what is at a path in the payload, whichever parts telejson wrote as references. */
type Read = (from: unknown, ...path: readonly string[]) => unknown;

const readerOf =
  (payload: unknown): Read =>
  (from, ...path) =>
    path.reduce(
      (value, key) => resolveTelejson(property(value, key), payload),
      resolveTelejson(from, payload),
    );

/** Text somebody wrote, or null when there is none. */
function written(value: unknown, max: number): string | null {
  const text = typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
  return typeof text === 'string' && text.trim() !== '' ? shortened(text.trim(), max) : null;
}

const label = (value: unknown): string | null => written(value, maxDisplayValueLength);

/** Docs generators that only name the kind of a type leave the type itself in `raw`. */
const kinds = new Set(['union', 'enum', 'signature', 'other']);

function typeOf(argType: unknown, read: Read): string | null {
  const summary = label(read(argType, 'table', 'type', 'summary'));
  const raw = label(read(argType, 'type', 'raw'));
  if (summary !== null && !(kinds.has(summary) && raw !== null)) return summary;
  return raw ?? label(read(argType, 'type', 'name')) ?? label(read(argType, 'type'));
}

/** The kind of the control; null for none, or one that is switched off. */
function controlOf(argType: unknown, read: Read): string | null {
  const control = read(argType, 'control');
  if (read(control, 'disable') === true) return null;
  return label(read(control, 'type')) ?? (typeof control === 'string' ? label(control) : null);
}

function propOf(name: string, argType: unknown, read: Read, payload: unknown): Prop {
  const options = read(argType, 'options');
  return {
    name: shortened(name, maxDisplayValueLength),
    type: typeOf(argType, read),
    required: read(argType, 'type', 'required') === true,
    description: written(read(argType, 'description'), maxDescriptionLength),
    defaultValue: label(read(argType, 'table', 'defaultValue', 'summary')),
    control: controlOf(argType, read),
    ...(Array.isArray(options)
      ? {
          options: options
            .slice(0, maxDocumentedProps)
            .map((option) => displayValue(option, payload)),
        }
      : {}),
  };
}

function entriesOf(value: unknown): [string, unknown][] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).filter(([name]) => name !== '');
}

/** The props the story's `argTypes` document, but for the ones they hide from the table. */
function propsOf(read: Read, payload: unknown): Prop[] {
  return entriesOf(read(payload, 'argTypes'))
    .filter(([, argType]) => read(argType, 'table', 'disable') !== true)
    .slice(0, maxDocumentedProps)
    .map(([name, argType]) => propOf(name, argType, read, payload));
}

/** The args the story sets. */
function argsOf(read: Read, payload: unknown): StoryDetails['args'] {
  return entriesOf(read(payload, 'initialArgs'))
    .filter(([, value]) => resolveTelejson(value, payload) !== undefined)
    .slice(0, maxDocumentedProps)
    .map(([name, value]) => ({
      name: shortened(name, maxDisplayValueLength),
      value: displayValue(value, payload),
    }));
}

/**
 * What the payload of Storybook's `storyPrepared` says of a story: `argTypes`, `initialArgs` and
 * `parameters.docs.description`. It is what a project wrote, so anything of another shape is left
 * out, and long text is cut.
 */
export function describeStory(payload: unknown): StoryDescription {
  const read = readerOf(payload);
  const description = (of: string): string | null =>
    written(read(payload, 'parameters', 'docs', 'description', of), maxDescriptionLength);
  return {
    component: { description: description('component'), props: propsOf(read, payload) },
    description: description('story'),
    args: argsOf(read, payload),
  };
}
