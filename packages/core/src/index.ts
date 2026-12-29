// Public surface of @targus/core. Pure domain code only: no I/O, no Node builtins, and no
// dependency other than zod, pixelmatch and pngjs (enforced by .dependency-cruiser.cjs).
// The root entry is the browser-safe surface (./browser.ts) plus the PNG image code, whose pngjs
// dependency needs Node's util, zlib and stream. Browser code imports `@targus/core/browser`
// (ADR 0025).
export * from './browser.ts';
export {
  fitHeight,
  hiddenOn,
  looksTheSame,
  type FitHeightInput,
  type FittedHeight,
  type Hidden,
} from './full-height/fit-height.ts';
export { planTiles, type Tile, type TilePlan } from './full-height/plan-tiles.ts';
export { decodePng } from './images/decode-png.ts';
export { gestureHandleRegions, homeIndicatorRegions } from './images/device-screen.ts';
export {
  defaultDiffThreshold,
  diffImages,
  type DiffImagesOptions,
  type DiffImagesResult,
} from './images/diff-images.ts';
export { isBlankPng, isBlankScreen } from './images/is-blank.ts';
export { joinTiles, tilesAgree, type ShotTile } from './images/join-tiles.ts';
export { movingRegions } from './images/moving-regions.ts';
export { makeThumbnail, maxThumbnailSize, thumbnailSize } from './images/thumbnail.ts';
