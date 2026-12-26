import type { LibraryStory } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { imageUrl } from '../../api-client/index.ts';
import { SnapshotImage } from '../../components/SnapshotImage.tsx';
import type { Size } from './capture-sizes.ts';

export interface StoryImageProps {
  readonly story: LibraryStory;
  readonly alt: string;
  /** Called with the image's hash and its size in pixels once it has loaded. */
  readonly onSize?: (hash: string, size: Size) => void;
}

/** The story's picture, or, for one that never rendered, a note that there is none. */
export function StoryImage({ story, alt, onSize }: StoryImageProps): ReactElement {
  const { imageHash } = story;
  if (imageHash === null) return <span className="snapshot-image image-error">Did not render</span>;
  return (
    <SnapshotImage
      src={imageUrl(imageHash)}
      alt={alt}
      onLoad={(_, pixels) => {
        onSize?.(imageHash, pixels);
      }}
    />
  );
}
