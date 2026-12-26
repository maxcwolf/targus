import { z } from 'zod';

// Bounds on the text a client sends. One request must not be able to fill the database, and one odd
// story must not cost a run its whole build.

/** The most stories one request may name: several captures each of a very large app. */
export const maxStories = 10_000;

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

/**
 * Text that identifies something, so it is refused, not cut: two long ids could become one. A NUL
 * is refused too: it separates a story id from its variant in keys.
 */
function identifier(max: number) {
  return z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\0\p{Cs}]*$/u, 'contains a character that cannot be stored');
}

export const StoryId = identifier(500);
export const VariantName = identifier(120);
/** The branch or device of a build. */
export const BuildLabel = identifier(255);
