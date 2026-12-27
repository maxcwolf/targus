import type { PreviewWindow } from './web-preview-scripts.ts';

// Functions that run inside the browser page of a web capture, as in web-preview-scripts.ts, and
// read what Storybook knows of the story in it.

/** What `readStoryDocs` answers: what Storybook sends for a prepared story, and its play function. */
export interface StoryDocs {
  readonly payload: unknown;
  readonly hasPlay: boolean;
}

/**
 * What `read` gives, with what JSON lacks written the way Storybook's channel does (telejson), so that the
 * captures of a device and of the web are read alike. It stops where a value goes deep, as one that
 * contains itself does, or gets large. A part that throws when it is read is written as one that is
 * too deep.
 */
export function toMarked(read: () => unknown): unknown {
  const maxDepth = 10;
  const unread = '[Object]';
  let left = 2000;
  const nameOf = (item: { readonly name: string; readonly displayName?: unknown }): string =>
    typeof item.displayName === 'string' ? item.displayName : item.name;
  /** How a value of each type is written; one of any other type is a value of JSON. */
  const writers: Partial<Record<string, (item: never) => unknown>> = {
    undefined: () => '_undefined_',
    function: (item: { readonly name: string }) => `_function_${nameOf(item)}|`,
    symbol: (item: symbol) => `_symbol_${item.description ?? ''}`,
    bigint: (item: bigint) => `_bigint_${String(item)}`,
    number: (item: number) => (Number.isFinite(item) ? item : `_${String(item)}_`),
  };
  /** The fields of an object, and the name of its class when it has one. */
  const fieldsOf = (item: object, depth: number): object => {
    const { constructor: made } = item as { readonly constructor?: { readonly name?: string } };
    const name = made?.name ?? '';
    const isPlain = name === '' || name === 'Object';
    const note = isPlain ? {} : { __isClassInstance__: true, __className__: name };
    const fields = Object.keys(item).map((key) => [
      key,
      marked(() => item[key as keyof typeof item], depth + 1),
    ]);
    return { ...note, ...(Object.fromEntries(fields) as object) };
  };
  const objectOf = (item: object, depth: number): unknown => {
    if (item instanceof Date) return `_date_${item.toJSON()}`;
    if (item instanceof RegExp) return `_regexp_${item.flags}|${item.source}`;
    if (item instanceof Error) {
      const { name, message } = item;
      return { __isConvertedError__: true, errorProperties: { name, message } };
    }
    if (depth === maxDepth || left < 0) return unread;
    if (Array.isArray(item)) return item.map((entry) => marked(() => entry, depth + 1));
    const { toJSON } = item as { readonly toJSON?: unknown };
    if (typeof toJSON === 'function') return marked(() => toJSON.call(item) as unknown, depth + 1);
    return fieldsOf(item, depth);
  };
  const marked = (get: () => unknown, depth: number): unknown => {
    left -= 1;
    try {
      const item = get();
      const write = writers[typeof item];
      if (write) return write(item as never);
      return typeof item === 'object' && item !== null ? objectOf(item, depth) : item;
    } catch {
      return unread;
    }
  };
  return marked(read, 0);
}

/**
 * What the story store knows of the story, as the payload of Storybook's `storyPrepared`; null when
 * it does not know the story. A component's description comes from its comment in the source when
 * the story file sets none.
 */
export async function readStoryDocs(
  win: Pick<PreviewWindow, '__targus'>,
  mark: typeof toMarked,
  storyId: string,
): Promise<StoryDocs | null> {
  const story = await win.__targus?.store()?.loadStory({ storyId });
  if (story === undefined) return null;
  const { parameters = {}, component } = story;
  const docs = (parameters.docs ?? {}) as {
    description?: object;
    extractComponentDescription?: (component: unknown, context: object) => unknown;
  };
  const fromSource = (): unknown => {
    try {
      return component ? docs.extractComponentDescription?.(component, story) : null;
    } catch {
      return null;
    }
  };
  /** Each on its own, so that one large value does not cost the others. */
  const markEach = (values: Record<string, unknown> = {}): object =>
    Object.fromEntries(Object.keys(values).map((name) => [name, mark(() => values[name])]));
  const description = mark(() => ({ component: fromSource(), ...docs.description }));
  return {
    payload: {
      argTypes: markEach(story.argTypes),
      initialArgs: markEach(story.initialArgs),
      parameters: { docs: { description } },
    },
    hasPlay: typeof story.playFunction === 'function',
  };
}
