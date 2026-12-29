import type { Snapshot } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import { canvasStyle, Stage, stageClass } from './Stage.tsx';
import { captureLayers, diffLayers, diffTitle } from './stage-layers.ts';
import { StageMarks } from './StageMarks.tsx';
import type { ImageKind, ViewerState } from './useViewer.ts';

function missingText(kind: ImageKind, snapshot: Snapshot): string {
  if (kind === 'baseline') {
    return snapshot.state === 'new' ? 'No baseline: this story is new.' : 'No baseline';
  }
  if (snapshot.state === 'removed') return 'No new image: this story was removed.';
  if (snapshot.state === 'error') return 'No new image: the story failed to render.';
  if (snapshot.state === 'skipped') return 'No new image: this build skipped the story.';
  return 'No new image';
}

/** In place of a capture that does not exist: as large as the other one, once that has loaded. */
function Missing({ kind, snapshot, viewer }: ImagePaneProps): ReactElement {
  const { canvas } = viewer.stage;
  return (
    <div
      className={canvas ? `missing ${stageClass(canvas)}` : 'missing'}
      style={canvasStyle(canvas)}
    >
      {missingText(kind, snapshot)}
    </div>
  );
}

export interface ImagePaneProps {
  readonly kind: ImageKind;
  readonly snapshot: Snapshot;
  readonly viewer: ViewerState;
  /** Above the card, e.g. which build the capture is from. */
  readonly label?: ReactNode;
  /**
   * Draw the other capture too, hidden behind this one. Switching between them is then instant,
   * so that a small change is seen as a jump and not lost in a flash of the background.
   */
  readonly holdOther?: boolean;
}

/** One capture on a card, the changed pixels highlighted over the new one, or why it is missing. */
export function ImagePane(props: ImagePaneProps): ReactElement {
  const { kind, snapshot, viewer, label, holdOther = false } = props;
  const shown = [
    ...captureLayers(kind, snapshot, viewer),
    ...(kind === 'current' ? diffLayers(snapshot, viewer) : []),
  ];
  const other = holdOther
    ? captureLayers(kind === 'current' ? 'baseline' : 'current', snapshot, viewer)
    : [];
  const hidden = other.map((layer) => ({ ...layer, hidden: true }));
  return (
    <div className="viewer-capture">
      {label}
      {shown.length === 0 ? (
        <Missing {...props} />
      ) : (
        <Stage
          canvas={viewer.stage.canvas}
          layers={[...hidden, ...shown]}
          onImageLoad={viewer.onImageLoad}
          onImageError={viewer.onImageError}
          zoomed={viewer.zoom.level !== 'fit'}
          title={shown.length > 1 ? diffTitle : undefined}
        >
          <StageMarks snapshot={snapshot} viewer={viewer} />
        </Stage>
      )}
    </div>
  );
}
