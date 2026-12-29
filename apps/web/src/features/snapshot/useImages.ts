import { useQueryClient } from '@tanstack/react-query';
import type { Snapshot } from '@targus/core/browser';
import { useCallback, useEffect, useState } from 'react';

import { imageUrl, queryKeys } from '../../api-client/index.ts';
import type { Size } from './stage-sizes.ts';

export interface ViewerImages {
  /**
   * The image URLs that have loaded on this page, each with its size (null when the browser gave
   * none). Images are content-addressed, so a URL that has loaded once shows the same pixels for
   * any snapshot that references it.
   */
  readonly loaded: ReadonlyMap<string, Size | null>;
  /** The image URLs that could not be loaded, until a retry succeeds. */
  readonly failed: ReadonlySet<string>;
  /** Record that the image at this URL has loaded, and its size in its own pixels. */
  readonly onImageLoad: (src: string, size: Size) => void;
  readonly onImageError: (src: string) => void;
}

/** What became of the images the viewer put on screen. */
export function useImages(): ViewerImages {
  const queryClient = useQueryClient();
  const [loaded, setLoaded] = useState<ViewerImages['loaded']>(new Map());
  const [failed, setFailed] = useState<ViewerImages['failed']>(new Set());
  const onImageLoad = useCallback((src: string, size: Size) => {
    const known = size.width > 0 && size.height > 0 ? size : null;
    setLoaded((current) => (current.has(src) ? current : new Map([...current, [src, known]])));
    setFailed((current) =>
      current.has(src) ? new Set([...current].filter((other) => other !== src)) : current,
    );
  }, []);
  const onImageError = useCallback(
    (src: string) => {
      setFailed((current) => new Set([...current, src]));
      // An <img> gives no status. If it was a 401, asking who is signed in shows the notice.
      void queryClient.invalidateQueries({ queryKey: queryKeys.me, exact: true });
    },
    [queryClient],
  );
  return { loaded, failed, onImageLoad, onImageError };
}

/** Every image of the snapshots, as one string: an effect compares its dependencies by identity. */
function imageUrls(snapshots: readonly (Snapshot | undefined)[]): string {
  return snapshots
    .flatMap((snapshot) => [snapshot?.imageHash, snapshot?.baselineHash, snapshot?.diffHash])
    .filter((hash): hash is string => typeof hash === 'string')
    .map(imageUrl)
    .join(' ');
}

/**
 * Once `ready`, have the browser fetch every image of these snapshots, so the next one is there
 * when the reviewer is. Images are immutable, so the cache answers later. This does not count as
 * having loaded them: only an image on screen does, or a decision could be made on unseen pixels.
 */
export function usePreload(snapshots: readonly (Snapshot | undefined)[], ready: boolean): void {
  const urls = imageUrls(snapshots);
  useEffect(() => {
    if (!ready || urls === '') return;
    for (const url of urls.split(' ')) new Image().src = url;
  }, [urls, ready]);
}
