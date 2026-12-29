import type { GetLibraryResponse } from '@targus/core/browser';

import { joinParts, variantParts } from '../../components/variant-label.ts';
import type { Capture } from './useOtherPlatforms.ts';

const systemMode = (): 'light' | 'dark' =>
  globalThis.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

/** What the live story is called where nothing sets it apart from the capture. */
export const plainLabel = 'Live';

/**
 * What the live story is called next to a capture. It always runs in its default variant, and with
 * the light or dark mode of the reader's own system, so where the capture is of another the two can
 * differ for that reason alone, and this says so. An app that has one look stays as it is, which
 * cannot be seen from outside the sandbox, so it says how the system is and not how the story is.
 */
export function liveLabel({ story, build }: Capture): string {
  const { mode, appearance, size } = variantParts(story.variant);
  const lacking = joinParts(mode, size);
  const shown = systemMode();
  return [
    plainLabel,
    ...(lacking === '' ? [] : [`without ${lacking}`]),
    ...((appearance ?? build.appearance ?? 'light') === shown
      ? []
      : [`with your system in ${shown} mode`]),
  ].join(', ');
}

/** Whether the app is known to have a dark look: this library has a capture of it, of any story. */
export function goesDark({ build, stories }: GetLibraryResponse): boolean {
  return (
    build?.appearance === 'dark' ||
    stories.some(({ variant }) => variantParts(variant).appearance === 'dark')
  );
}
