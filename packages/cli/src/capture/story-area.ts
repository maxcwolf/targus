import type { PageBox, StoryDrawing } from './web-story-drawing.ts';

/** The part of the page a capture shows. */
export interface StoryArea {
  /** In whole CSS pixels, so the crop never cuts into the story. */
  readonly clip: PageBox;
  /** The clip is just what the viewport shows. */
  readonly isViewport: boolean;
}

/**
 * What a capture shows of a story (ADR 0054): the box around its root and everything it drew
 * outside of it. An element with a fixed position is laid out against the viewport, so the box then
 * holds the whole viewport. So it does when the root has no size: the story drew nothing, or only
 * things that are positioned.
 */
export function storyArea({ root, outside, hasFixed, viewport, page }: StoryDrawing): StoryArea {
  const boxes = [...outside];
  if (root !== null) boxes.push(root);
  if (root === null || hasFixed) boxes.push(viewport);
  const x = Math.floor(Math.max(0, Math.min(...boxes.map((box) => box.x))));
  const y = Math.floor(Math.max(0, Math.min(...boxes.map((box) => box.y))));
  const right = Math.min(page.width, Math.max(...boxes.map((box) => box.x + box.width)));
  const bottom = Math.min(page.height, Math.max(...boxes.map((box) => box.y + box.height)));
  const clip = { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
  const isViewport =
    x === viewport.x &&
    y === viewport.y &&
    clip.width === viewport.width &&
    clip.height === viewport.height;
  return { clip, isViewport };
}
