import { sha256Hex } from '../capture/png.ts';

/** Entries for images keyed `id` or `id@mode`, which are stored. */
export function seedImages(
  pngs: Readonly<Record<string, Uint8Array | readonly Uint8Array[]>>,
  images: Map<string, Uint8Array>,
) {
  return Object.entries(pngs).flatMap(([key, ofStory]) => {
    const [storyId = key, variant = 'default'] = key.split('@');
    return [ofStory].flat().map((png) => {
      const imageHash = sha256Hex(png);
      images.set(imageHash, png);
      return { storyId, variant, imageHash };
    });
  });
}
