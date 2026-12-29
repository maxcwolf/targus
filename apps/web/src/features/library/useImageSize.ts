import { useEffect, useState } from 'react';

import { imageUrl } from '../../api-client/index.ts';
import type { Size } from './capture-sizes.ts';

/** The size of an image in pixels, once it has loaded; it does not have to be on the page. */
export function useImageSize(hash: string | null | undefined): Size | undefined {
  const [known, setKnown] = useState<{ readonly hash: string; readonly size: Size }>();
  useEffect(() => {
    if (hash === undefined || hash === null) return undefined;
    const image = new Image();
    image.onload = () => {
      setKnown({ hash, size: { width: image.naturalWidth, height: image.naturalHeight } });
    };
    image.src = imageUrl(hash);
    return () => {
      image.onload = null;
    };
  }, [hash]);
  return known !== undefined && known.hash === hash ? known.size : undefined;
}
