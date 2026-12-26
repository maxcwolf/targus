import { ContentSize } from '@targus/core/browser';

const appearances = { light: 'Light', dark: 'Dark' } as const;
type Appearance = keyof typeof appearances;

const isAppearance = (part: string | undefined): part is Appearance =>
  part !== undefined && part in appearances;

/** What a variant is made of. A part that is as by default is undefined. */
interface VariantParts {
  /** The project's own name for it, as it was written. */
  readonly mode: string | undefined;
  readonly appearance: Appearance | undefined;
  /** In words: "Text size AX5". */
  readonly size: string | undefined;
}

/**
 * The capture joins what differs from the default with `-`, in the order mode, appearance, text
 * size: `dark-ax5`.
 */
export function variantParts(variant: string): VariantParts {
  const parts = variant === 'default' ? [] : variant.split('-');
  const size = ContentSize.safeParse(parts.at(-1));
  if (size.success) parts.pop();
  const last = parts.at(-1);
  const appearance = isAppearance(last) ? last : undefined;
  if (appearance !== undefined) parts.pop();
  return {
    mode: parts.length > 0 ? parts.join('-') : undefined,
    appearance,
    size: size.success ? `Text size ${size.data.toUpperCase()}` : undefined,
  };
}

/** Several parts of a variant in words, those that there are. */
export function joinParts(...parts: readonly (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined).join(' · ');
}

/** A variant as people read it: `dark-ax5` is "Dark · Text size AX5". */
export function variantLabel(variant: string): string {
  if (variant === 'default') return 'Default';
  const { mode, appearance, size } = variantParts(variant);
  return joinParts(mode, appearance && appearances[appearance], size);
}
