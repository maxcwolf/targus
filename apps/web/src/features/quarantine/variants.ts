import type { Snapshot } from '@targus/core/browser';

import { variantLabel } from '../../components/variant-label.ts';

/** "Default, Dark, Text size AX5": the default one first. */
export function variantNames(variants: readonly string[]): string {
  const isDefault = (variant: string): boolean => variant === 'default';
  return [...variants.filter(isDefault), ...variants.filter((v) => !isDefault(v))]
    .map(variantLabel)
    .join(', ');
}

/** What the button that releases a quarantine of `variants` says before it does. */
export function releaseLabel(variants: readonly string[]): string {
  return variants.length === 1 ? 'Release story' : `Release ${String(variants.length)} variants`;
}

/** The variants of the snapshot's story that were quarantined with it, its own included. */
export function quarantinedTogether(
  snapshots: readonly Snapshot[],
  { storyId, quarantine }: Snapshot,
): string[] {
  return snapshots
    .filter((other) => other.storyId === storyId && other.quarantine?.at === quarantine?.at)
    .map(({ variant }) => variant);
}

/** The other variants of the story that still decide checks. */
export function otherVariants(
  snapshots: readonly Snapshot[],
  { storyId, variant }: Snapshot,
): string[] {
  return snapshots
    .filter(
      (other) =>
        other.storyId === storyId &&
        other.variant !== variant &&
        other.state !== 'removed' &&
        other.quarantine === undefined,
    )
    .map((other) => other.variant);
}
