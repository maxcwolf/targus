import { diffImages, type DiffImagesOptions } from '@targus/core';

/** How two captures compare: the differing pixels, also as a share of the image. */
export interface ImageComparison {
  readonly diffPixels: number;
  readonly ratio: number;
  readonly sizeChanged: boolean;
  readonly diffPng: Uint8Array | null;
}

export type CompareImages = (
  a: Uint8Array,
  b: Uint8Array,
  options: DiffImagesOptions,
) => ImageComparison;

/** The real `CompareImages`: pixelmatch through core's `diffImages` (ADR 0003). */
export const compareWithCore: CompareImages = (a, b, options) => {
  const { ratio, differingPixels, sizeMismatch, diffPng } = diffImages(a, b, options);
  return { ratio, diffPixels: differingPixels, sizeChanged: sizeMismatch, diffPng };
};
