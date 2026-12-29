import type { Snapshot } from '@targus/core/browser';
import { type ReactElement, type ReactNode, useState } from 'react';

import { SplitControl } from '../../components/CompareSlider.tsx';
import { ImagePane } from './ImagePane.tsx';
import { Stage, type StageLayer } from './Stage.tsx';
import { captureLayers, captureNames, diffLayers, diffTitle } from './stage-layers.ts';
import { splitClip } from './stage-sizes.ts';
import { StageMarks } from './StageMarks.tsx';
import type { ImageKind, ViewerState } from './useViewer.ts';

/** Which build each capture is from: a link, or a few words. */
export type ViewerLabels = Readonly<Record<ImageKind, ReactNode>>;

export interface ViewerBodyProps {
  readonly snapshot: Snapshot;
  readonly viewer: ViewerState;
  readonly labels: ViewerLabels;
}

function CaptureLabel(props: { readonly kind: ImageKind; readonly labels: ViewerLabels }) {
  return (
    <span className="viewer-label">
      <strong>{captureNames[props.kind]}</strong> {props.labels[props.kind]}
    </span>
  );
}

function TwoUp({ snapshot, viewer, labels }: ViewerBodyProps): ReactElement {
  return (
    <div className="two-up">
      {(['baseline', 'current'] as const).map((kind) => (
        <ImagePane
          key={kind}
          kind={kind}
          snapshot={snapshot}
          viewer={viewer}
          label={<CaptureLabel kind={kind} labels={labels} />}
        />
      ))}
    </div>
  );
}

function SliderFallback(props: ViewerBodyProps & { readonly why: string }): ReactElement {
  return (
    <div className="mode-fallback">
      <p className="muted">{props.why}</p>
      <TwoUp {...props} />
    </div>
  );
}

/**
 * Both captures on one canvas, cut at the split: left of the line is the baseline, right of it
 * the new capture. With Diff on, the changes are marked on the new one only, as in the other modes:
 * over the baseline, a mark would hide what the slider is there to compare.
 */
function Slider(props: ViewerBodyProps): ReactElement {
  const { snapshot, viewer, labels } = props;
  const [position, setPosition] = useState(50);
  const { canvas } = viewer.stage;
  if (snapshot.baselineHash === null || snapshot.imageHash === null) {
    return <SliderFallback {...props} why="The slider needs both a baseline and a new image." />;
  }
  if (viewer.images === 'failed') {
    return <SliderFallback {...props} why="The slider needs both images to have loaded." />;
  }
  const cut = (kind: ImageKind, layers: readonly StageLayer[]) =>
    layers.map((layer) => ({
      ...layer,
      look: {
        ...layer.look,
        style: { ...layer.look?.style, clipPath: splitClip(kind, position, layer.size, canvas) },
      },
    }));
  const overlay = cut('current', diffLayers(snapshot, viewer));
  return (
    <div className="viewer-capture compare-slider">
      <span className="slider-labels">
        <CaptureLabel kind="baseline" labels={labels} />
        <CaptureLabel kind="current" labels={labels} />
      </span>
      <Stage
        canvas={canvas}
        layers={[
          ...cut('current', captureLayers('current', snapshot, viewer)),
          ...cut('baseline', captureLayers('baseline', snapshot, viewer)),
          ...overlay,
        ]}
        onImageLoad={viewer.onImageLoad}
        onImageError={viewer.onImageError}
        zoomed={viewer.zoom.level !== 'fit'}
        title={overlay.length > 0 ? diffTitle : undefined}
      >
        <StageMarks snapshot={snapshot} viewer={viewer} />
        <SplitControl position={position} onChange={setPosition} />
      </Stage>
    </div>
  );
}

/** The image area for the active mode. */
export function ViewerBody(props: ViewerBodyProps): ReactElement {
  if (props.viewer.mode === 'slider') return <Slider {...props} />;
  if (props.viewer.mode === 'two-up') return <TwoUp {...props} />;
  return (
    <div className="one-up">
      <ImagePane {...props} kind={props.viewer.side} holdOther />
    </div>
  );
}
