import type { Snapshot } from '@targus/core/browser';

import { imageUrl } from '../../api-client/index.ts';
import { changedRegions, type Region } from './changed-regions.ts';
import { readPixels } from './read-pixels.ts';
import { useHotkeys } from '../../components/useHotkeys.ts';
import { usePerSnapshot } from './usePerSnapshot.ts';
import { useShownId } from './useShownId.ts';
import type { Zoom } from './useZoom.ts';

/** The changed areas of a snapshot, once the reviewer has asked for one, and which is shown. */
export interface ShownChange {
  readonly regions: readonly Region[];
  readonly index: number;
  /** How often the reviewer has gone to a change: the ring is drawn anew each time. */
  readonly visits: number;
}

export interface Changes {
  readonly shown: ShownChange | null;
  /** Zoom to the first changed area, then to the next one each time, and round again. */
  readonly next: () => void;
}

/** Finds the changed areas in the diff image and brings them to the middle, one by one (`c`). */
export function useChanges(
  snapshot: Snapshot,
  zoom: Zoom,
  notify: (message: string) => void,
): Changes {
  const [shown, setShown] = usePerSnapshot<ShownChange | null>(snapshot.id, null);
  const onScreen = useShownId(snapshot.id);
  const { diffHash } = snapshot;
  const show = (regions: readonly Region[], index: number): void => {
    const region = regions[index];
    if (!region) {
      notify('No changed area found');
      return;
    }
    setShown({ regions, index, visits: (shown?.visits ?? 0) + 1 });
    zoom.show(region);
  };
  const next = (): void => {
    if (diffHash === null) return;
    if (shown) {
      show(shown.regions, (shown.index + 1) % shown.regions.length);
      return;
    }
    readPixels(imageUrl(diffHash)).then(
      (pixels) => {
        if (onScreen.current === snapshot.id) show(changedRegions(pixels), 0);
      },
      () => {
        notify('Could not read the diff image');
      },
    );
  };
  useHotkeys({ c: next });
  return { shown, next };
}
