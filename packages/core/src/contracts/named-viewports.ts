import { z } from 'zod';

/** The viewports Storybook offers when a project configures none, by name (`MINIMAL_VIEWPORTS`). */
const storybookViewports: Readonly<Record<string, unknown>> = {
  mobile1: { styles: { width: '320px', height: '568px' } },
  mobile2: { styles: { width: '414px', height: '896px' } },
  tablet: { styles: { width: '834px', height: '1112px' } },
  desktop: { styles: { width: '1280px', height: '1024px' } },
  responsive: { styles: { width: '100%', height: '100%' } },
};

const Named = z.object({
  styles: z.object({ width: z.string().optional(), height: z.string().optional() }),
});
const RawModes = z.record(z.string(), z.looseObject({ viewport: z.unknown().optional() }));
const Viewports = z.record(z.string(), z.unknown());

/** Its size, without a side of `100%`, which is the run's; undefined when both sides are. */
function sizeOf({ styles }: z.infer<typeof Named>): Record<string, unknown> | undefined {
  const sides = Object.entries(styles).filter(([, side]) => side !== undefined && side !== '100%');
  return sides.length === 0 ? undefined : Object.fromEntries(sides);
}

/**
 * A story's raw `parameters.targus` or `parameters.chromatic` in which every mode viewport given
 * by name (`viewport: 'mobile1'`) is replaced with its size, taken from `viewports`, the
 * `parameters.viewport.options` of the Storybook, or else from Storybook's own list. A name that
 * is in neither stays, and the modes schema refuses it.
 */
export function withNamedViewports(raw: unknown, viewports: unknown): unknown {
  const holder = z.looseObject({ modes: RawModes }).safeParse(raw);
  if (!holder.success) return raw;
  const known = Viewports.catch({}).parse(viewports);
  const resolve = (viewport: unknown): unknown => {
    if (typeof viewport !== 'string') return viewport;
    const named = Named.safeParse(known[viewport] ?? storybookViewports[viewport]);
    return named.success ? sizeOf(named.data) : viewport;
  };
  const modes = Object.entries(holder.data.modes).map(([name, mode]) => [
    name,
    'viewport' in mode ? { ...mode, viewport: resolve(mode.viewport) } : mode,
  ]);
  return { ...holder.data, modes: Object.fromEntries(modes) as unknown };
}
