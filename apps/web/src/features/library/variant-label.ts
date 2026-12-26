import { ContentSize } from '@targus/core/browser';

const appearances: Readonly<Record<string, string>> = { light: 'Light', dark: 'Dark' };

/**
 * A variant as people read it. The capture joins what differs from the default with `-`, in the
 * order mode, appearance, text size: `dark-ax5` is "Dark · Text size AX5". A mode is the project's
 * own name, and stays as it was written.
 */
export function variantLabel(variant: string): string {
  if (variant === 'default') return 'Default';
  const parts = variant.split('-');
  const labels: string[] = [];
  const size = ContentSize.safeParse(parts.at(-1));
  if (size.success) {
    labels.unshift(`Text size ${size.data.toUpperCase()}`);
    parts.pop();
  }
  const appearance = appearances[parts.at(-1) ?? ''];
  if (appearance !== undefined) {
    labels.unshift(appearance);
    parts.pop();
  }
  if (parts.length > 0) labels.unshift(parts.join('-'));
  return labels.join(' · ');
}
