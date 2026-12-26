import type { Capture } from './useOtherPlatforms.ts';
import { joinParts, variantParts } from '../../components/variant-label.ts';

const systemMode = (): 'light' | 'dark' =>
  globalThis.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

/**
 * What the live story is called beside a capture. It always runs in its default variant, and in the
 * light or dark mode of the reader's own system, so where the capture is of another the two differ
 * for that reason alone, and this says so.
 */
export function liveLabel({ story, build }: Capture): string {
  const { mode, appearance, size } = variantParts(story.variant);
  const lacking = joinParts(mode, size);
  const shown = systemMode();
  return [
    'Live',
    ...(lacking === '' ? [] : [`without ${lacking}`]),
    ...((appearance ?? build.appearance ?? 'light') === shown
      ? []
      : [`in your system’s ${shown} mode`]),
  ].join(', ');
}
