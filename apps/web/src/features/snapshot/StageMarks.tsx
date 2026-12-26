import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { regionBox } from './stage-sizes.ts';
import type { ViewerState } from './useViewer.ts';

/**
 * What is drawn over the captures themselves: the areas the diff leaves out, hatched, and a ring
 * around the change the reviewer has just gone to, which fades.
 */
export function StageMarks(props: {
  readonly snapshot: Snapshot;
  readonly viewer: ViewerState;
}): ReactElement | null {
  const { shown } = props.viewer.changes;
  const { canvas } = props.viewer.stage;
  if (!canvas) return null;
  const change = shown?.regions[shown.index];
  return (
    <>
      {props.snapshot.ignoredRegions.map((region, index) => (
        <span
          // The areas of one snapshot never change, and two may be the same.
          key={index}
          className="ignored-region"
          style={regionBox(region, canvas)}
          title="The diff ignores this area"
        />
      ))}
      {change ? (
        <span key={shown.visits} className="change-ring" style={regionBox(change, canvas)} />
      ) : null}
    </>
  );
}
