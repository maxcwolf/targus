import type { CaptureReport } from './capture-stories.ts';

type CapturedAndSkipped = { readonly stories: readonly unknown[] } & Pick<CaptureReport, 'skipped'>;

const indexHint =
  'check the `stories` glob in .rnstorybook/main and that the app was built with Storybook and ' +
  'its regenerated storybook.requires';

/**
 * Whether a capture says nothing about any story. One that opened no story because the change cannot
 * have affected any says that all of them are as they were (ADR 0064).
 */
export function isEmptyCapture({ stories, skipped }: CapturedAndSkipped): boolean {
  return stories.length === 0 && !skipped.some(({ reason }) => reason === 'unaffected');
}

/** Why a capture has no story in it, as far as its report says. */
export function emptyCaptureMessage({ skipped }: Pick<CaptureReport, 'skipped'>): string {
  const own = skipped.filter(({ reason }) => reason === 'parameter').length;
  if (own > 0) {
    const kept = own === 1 ? 'the only story is' : `all ${own} stories are`;
    const all = own === skipped.length ? kept : 'every story --filter and --limit kept is';
    return `${all} skipped by \`parameters.targus.skip\`, so there is nothing to compare: capture at least one story`;
  }
  if (skipped.length > 0) {
    return '--filter or --limit left out every story, so there is nothing to compare: loosen them';
  }
  return `the story index is empty, so there is nothing to compare: ${indexHint}`;
}
