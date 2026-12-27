import type { LibraryStory } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { imageUrl } from '../../api-client/index.ts';
import { SnapshotImage } from '../../components/SnapshotImage.tsx';
import type { Size } from './capture-sizes.ts';

export interface StoryImageProps {
  readonly story: LibraryStory;
  readonly alt: string;
  /** For a picture the page is about: loaded at once, and offered again when it fails. */
  readonly main?: boolean;
  /** Where the picture is; the whole of it, in its own size, unless said otherwise. */
  readonly urlOf?: (hash: string) => string;
  /** Called with the image's hash and its size in pixels once it has loaded. */
  readonly onSize?: (hash: string, size: Size) => void;
}

/** The story's picture, or, for one that never rendered, a note that there is none. */
export function StoryImage({
  story,
  alt,
  main = false,
  urlOf = imageUrl,
  onSize,
}: StoryImageProps): ReactElement {
  const { imageHash } = story;
  if (imageHash === null) return <span className="snapshot-image image-error">Did not render</span>;
  return (
    <SnapshotImage
      src={urlOf(imageHash)}
      alt={alt}
      main={main}
      onLoad={(_, pixels) => {
        onSize?.(imageHash, pixels);
      }}
    />
  );
}
