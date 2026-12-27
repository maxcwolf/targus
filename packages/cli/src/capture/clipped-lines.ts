import type { Clipped } from '@targus/core';

import type { CaptureManifest, StoryRecord } from './manifest.ts';
import { variantLabel } from './variant.ts';

/** Why what is below the fold is missing: of one story, or of every story of the app. */
export const notCaptured = (reason: string): string =>
  `content below the fold is not captured: ${reason}`;

/** The same of the whole app, for the end of a run, since it was said far up when it came up. */
export const notMeasuredLines = (reason: string | null): string[] =>
  reason === null ? [] : [`warning: ${notCaptured(reason)}`];

/** The most stories named, so that a large project does not bury the rest of the summary. */
const maxNamed = 10;

/** What should have been in the picture comes first: a list with a fixed height is often meant. */
const reasons = ['limit', 'modal', 'inner'] as const;

type Summary = Pick<CaptureManifest['summary'], 'platform' | 'pixelRatio'>;

/** The variants of one story whose picture lacks something for the same reason. */
type Cut = readonly { readonly story: StoryRecord; readonly hidden: number }[];

function whatIsMissing(
  reason: Clipped['reason'],
  cut: Cut,
  { platform, pixelRatio }: Summary,
): string {
  const unit = platform === 'web' ? 'px' : 'pt';
  const most = (values: readonly number[]): string => {
    const highest = Math.max(...values);
    return `${Math.min(...values) === highest ? '' : 'up to '}${highest}`;
  };
  if (reason === 'limit') {
    const heights = cut.map(({ story }) => Math.round(story.height / (pixelRatio ?? 1)));
    return `too tall, cut at ${most(heights)} ${pixelRatio === null ? 'pixels' : unit}`;
  }
  const more = `${most(cut.map(({ hidden }) => hidden))} ${unit} more`;
  return reason === 'modal'
    ? `${more}, cut off by a native Modal`
    : `${more} in a part with a fixed height`;
}

/** The stories that lack something for this reason, each with those of its variants that do. */
function cutsFor(reason: Clipped['reason'], stories: readonly StoryRecord[]): Cut[] {
  const cuts = stories.flatMap((story) =>
    story.clipped?.reason === reason ? [{ story, hidden: story.clipped.hidden }] : [],
  );
  const ids = new Set(cuts.map(({ story }) => story.id));
  return [...ids].map((id) => cuts.filter(({ story }) => story.id === id));
}

const countOf = (count: number): string => (count === 1 ? '1 story has' : `${count} stories have`);

/** The stories with a part missing that is not simply below the first screen, by name. */
function namedLines({ summary, stories }: CaptureManifest): string[] {
  const cuts = reasons.flatMap((reason) =>
    cutsFor(reason, stories).map((cut) => ({ reason, cut })),
  );
  if (cuts.length === 0) return [];
  const lines = cuts.map(({ reason, cut }) => {
    const labels = cut.map(({ story }) => variantLabel(story.id, story.variant)).join(', ');
    return `  ${labels}: ${whatIsMissing(reason, cut, summary)}`;
  });
  const count = new Set(cuts.flatMap(({ cut }) => cut.map(({ story }) => story.id))).size;
  const more = lines.length - maxNamed;
  return [
    `${countOf(count)} content that is not in ${count === 1 ? 'its' : 'their'} picture:`,
    ...lines.slice(0, maxNamed),
    ...(more > 0 ? [`  and ${more} more, under \`clipped\` in the manifest`] : []),
  ];
}

/** Says which stories of a capture have content their picture does not show (ADR 0071). */
export function clippedLines(manifest: CaptureManifest): string[] {
  const onlyScreen = cutsFor('screen', manifest.stories).length;
  return [
    ...notMeasuredLines(manifest.summary.notMeasured),
    ...namedLines(manifest),
    // One cause for all of them as a rule, which the run has named where it came up.
    ...(onlyScreen === 0
      ? []
      : [
          `${countOf(onlyScreen)} only the first screen in the picture: see ` +
            '"content below the fold is not captured" above',
        ]),
  ];
}
