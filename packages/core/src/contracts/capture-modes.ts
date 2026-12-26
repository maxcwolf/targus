import { z } from 'zod';

import type { CaptureMode, GlobalValue, ModeViewport } from '../ports/storybook-channel.ts';

/** A global's value as a mode sets it: any JSON value, such as `backgrounds: { value: '#000' }`. */
const GlobalJson: z.ZodType<GlobalValue> = z.json();

/** A side of a viewport: a number of CSS pixels, or the same as text, with or without `px`. */
const Side = z.union([
  z.number().int().min(1).max(10_000),
  z.string().regex(/^[1-9]\d{0,3}(px)?$/, {
    error: ({ input }) =>
      `${JSON.stringify(input)} is neither a size in pixels nor a viewport Storybook knows`,
  }),
]);
type Side = z.infer<typeof Side>;

/**
 * A mode's viewport: a width, or an object with a width, a height or both, in CSS pixels. A side
 * that is not given keeps the run's. A name from Storybook's viewport addon is replaced with its
 * size before this is parsed (`withNamedViewports`).
 */
const Viewport = z.union([
  Side,
  z
    .object({ width: Side.optional(), height: Side.optional() })
    .refine(({ width, height }) => width !== undefined || height !== undefined, 'give a width'),
]);

function isDisabled(mode: unknown): boolean {
  return typeof mode === 'object' && mode !== null && 'disable' in mode && mode.disable === true;
}

/**
 * One mode as Chromatic and `parameters.targus.modes` write it: globals, a viewport, disable. What
 * else a disabled mode says is not looked at, so it cannot be wrong.
 */
const Mode = z.preprocess(
  (mode) => (isDisabled(mode) ? { disable: true } : mode),
  z.object({ disable: z.boolean().optional(), viewport: Viewport.optional() }).catchall(GlobalJson),
);

/** `modes`: named modes, each captured as its own variant (web-plan.md step W5). */
export const Modes = z.record(
  z
    .string()
    .min(1)
    .max(60)
    .refine((name) => !/\p{Cc}/u.test(name), 'no control characters'),
  Mode,
);
export type Modes = z.infer<typeof Modes>;

function pixels(side: Side | undefined): number | null {
  if (side === undefined) return null;
  return typeof side === 'number' ? side : Number.parseInt(side, 10);
}

function modeViewport(viewport: z.infer<typeof Viewport> | undefined): ModeViewport | null {
  if (viewport === undefined) return null;
  if (typeof viewport !== 'object') return { width: pixels(viewport), height: null };
  return { width: pixels(viewport.width), height: pixels(viewport.height) };
}

/** The modes a story is captured in, in the order it lists them, without disabled ones. */
export function toCaptureModes(modes: Modes): CaptureMode[] {
  return Object.entries(modes).flatMap(([name, { disable, viewport, ...globals }]) =>
    disable === true ? [] : [{ name, globals, viewport: modeViewport(viewport) }],
  );
}

/** `modes` as a capture parameter: absent when a story names no mode, which is no modes at all. */
export function modesParameter(modes: Modes | undefined): { modes?: CaptureMode[] } {
  if (modes === undefined || Object.keys(modes).length === 0) return {};
  return { modes: toCaptureModes(modes) };
}
