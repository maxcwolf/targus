import { z } from 'zod';

// Bounds on the text a client sends. One request must not be able to fill the database, and one odd
// story must not cost a run its whole build.

/**
 * The most stories one request may name: several captures each of a very large app. The results of
 * that many fit in `maxResultsBytes`, at about 600 bytes each.
 */
export const maxStories = 8000;

/** How large the results of a build may be, as JSON. */
export const maxResultsBytes = 5 * 1024 * 1024;

/** A list with an entry per story. */
export function perStory<T extends z.ZodType>(entry: T) {
  return z.array(entry).max(maxStories, `a build has at most ${String(maxStories)} stories`);
}

/** The longest render error that is kept, in UTF-16 units. The end of a long stack says little. */
export const maxStoryErrorLength = 4000;

/** What Postgres refuses in text: a NUL, and half of a surrogate pair. D1 would store either. */
const unstorable = /[\0\p{Cs}]/gu;

/**
 * Text people read, such as a render error: cut to `max` and with characters no database takes
 * replaced. It is never refused, since that would fail a finished run over one story.
 */
export function shortened(text: string, max: number): string {
  const cut = text.length > max ? `${text.slice(0, max - 1)}…` : text;
  return cut.replace(unstorable, '\ufffd');
}

/** See `shortened`. */
export function readableText(max: number) {
  return z
    .string()
    .min(1)
    .transform((text) => shortened(text, max));
}

/** What `unstorable` finds is refused with this, where the text must stay as it is. */
export const storable = {
  pattern: /^[^\0\p{Cs}]*$/u,
  message: 'contains a character that cannot be stored',
} as const;

/**
 * Text that identifies something, so it is refused, not cut: two long ids could become one. A NUL
 * is refused too: it separates a story id from its variant in keys.
 */
export function identifier(max: number) {
  return z.string().min(1).max(max).regex(storable.pattern, storable.message);
}

/** The largest number a Postgres `integer` column holds. */
export const maxInteger = 2_147_483_647;

/** The number of a pull request, or one side of an image in pixels. */
export const PositiveInteger = z.number().int().positive().max(maxInteger);

export const StoryId = identifier(500);
export const VariantName = identifier(120);
/** The branch or device of a build. */
export const BuildLabel = identifier(255);
