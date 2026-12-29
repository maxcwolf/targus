import type { Snapshot } from '@targus/core/browser';

import { imageUrl } from '../../api-client/index.ts';
import type { StageLayer } from './Stage.tsx';
import type { ImageKind, ViewerState } from './useViewer.ts';

export const captureNames: Record<ImageKind, string> = { baseline: 'Baseline', current: 'New' };

/** One of the two captures of a snapshot as a layer; none when it has no such image. */
export function captureLayers(
  kind: ImageKind,
  snapshot: Snapshot,
  viewer: ViewerState,
): readonly StageLayer[] {
  const hash = kind === 'baseline' ? snapshot.baselineHash : snapshot.imageHash;
  if (hash === null) return [];
  return [{ src: imageUrl(hash), alt: captureNames[kind], size: viewer.stage[kind] }];
}

/**
 * The diff of a snapshot as a layer over its new capture, drawn in the viewer's diff style at its
 * opacity; none while Diff is off or the snapshot has no diff. None either over a capture that
 * failed to load: its own message would cover that one, and take the first press of "Try again".
 */
export function diffLayers(snapshot: Snapshot, viewer: ViewerState): readonly StageLayer[] {
  if (!viewer.diff || snapshot.diffHash === null) return [];
  const under = captureLayers('current', snapshot, viewer);
  if (under.some(({ src }) => viewer.failed.has(src))) return [];
  return [
    {
      src: imageUrl(snapshot.diffHash),
      alt: 'Diff',
      size: viewer.stage.diff,
      look: {
        className: `diff-layer diff-${viewer.diffStyle}`,
        style: { opacity: viewer.opacity / 100 },
      },
    },
  ];
}

/** The tooltip of a comparison that has the diff over it. */
export const diffTitle = 'The marked pixels are the changes pixelmatch found';
