import type { CaptureManifest, StoryRecord } from './manifest.ts';
import { variantLabel } from './variant.ts';

/** The most stories named, so that a large project does not bury the rest of the summary. */
const maxNamed = 10;

/** Says of these snapshots, by name, `how` they were captured; nothing without any. */
function warning(about: readonly StoryRecord[], field: keyof StoryRecord, how: string): string[] {
  if (about.length === 0) return [];
  const labels = about.slice(0, maxNamed).map(({ id, variant }) => variantLabel(id, variant));
  const count = about.length === 1 ? '1 snapshot was' : `${about.length} snapshots were`;
  const more = about.length - maxNamed;
  return [
    `warning: ${count} ${how}: ` +
      labels.join(', ') +
      (more > 0 ? ` and ${more} more, under \`${field}\` in the manifest` : ''),
  ];
}

/** Says which stories were captured before all their remote images were there (ADR 0062). */
export function missingImagesLines({ stories }: CaptureManifest): string[] {
  return warning(
    stories.filter(({ missingImages = 0 }) => missingImages > 0),
    'missingImages',
    'captured without all remote images, which failed to load or took longer than 5 seconds',
  );
}

/** Says which stories are not in the appearance of their variant, but in their own (ADR 0065). */
export function ownAppearanceLines({ stories }: CaptureManifest): string[] {
  const own = stories.filter(({ ownAppearance }) => ownAppearance !== undefined);
  const kept = own[0]?.ownAppearance ?? '';
  return warning(
    own,
    'ownAppearance',
    `captured in ${kept} mode in place of ${kept === 'light' ? 'dark' : 'light'}, ` +
      'because the story or a decorator sets it with Appearance.setColorScheme',
  );
}
