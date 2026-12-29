/**
 * Functions that run inside the browser page of a web capture and bring a story to
 * rest: loaded, and with its animations stopped (ADR 0054). `inPage` sends each one to the page, so each is self-contained; the unit tests call
 * them in Node with a fake window.
 */
import type { PreviewWindow } from './web-preview-scripts.ts';

interface PageImage {
  readonly complete: boolean;
  readonly currentSrc: string;
  readonly src: string;
  loading: string;
  addEventListener(event: 'load' | 'error', listener: () => void, options: { once: true }): void;
}

interface PageFont {
  readonly family: string;
  readonly status: string;
}

export interface AssetsWindow extends Pick<PreviewWindow, '__targus'> {
  readonly document: {
    readonly fonts: Iterable<PageFont> & { readonly ready: Promise<unknown> };
    readonly images: ArrayLike<PageImage>;
  };
}

/**
 * Wait for web fonts, every image, and two animation frames so the result is painted. A lazy
 * image is loaded too: one below the viewport is in the picture, and would never load by itself.
 */
export async function waitForAssets(win: AssetsWindow): Promise<void> {
  const images = Array.from(win.document.images);
  for (const image of images) image.loading = 'eager';
  await win.document.fonts.ready;
  await Promise.all(
    images.map((image) =>
      image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
          }),
    ),
  );
  await win.__targus?.nextFrame();
  await win.__targus?.nextFrame();
}

/** The images and fonts that are still loading, to name them when `waitForAssets` takes too long. */
export function pendingAssets(win: AssetsWindow): string[] {
  const images = Array.from(win.document.images).filter((image) => !image.complete);
  const fonts = Array.from(win.document.fonts).filter((font) => font.status === 'loading');
  return [
    ...images.map((image) => image.currentSrc || image.src),
    ...fonts.map((font) => `the font ${font.family}`),
  ];
}

interface PageAnimation {
  readonly effect: { getComputedTiming(): { readonly endTime?: unknown } } | null;
  readonly playbackRate: number;
  finish(): void;
  cancel(): void;
}

/**
 * Put every animation where the screenshot shows it: a finite one at its end, an endless one
 * before its start. The screenshot does the same (`animations: 'disabled'`), but the story is
 * measured before that, and an element that moves would have another box each time.
 */
export function stopAnimations(win: {
  readonly document: { getAnimations(): readonly PageAnimation[] };
}): void {
  for (const animation of win.document.getAnimations()) {
    const { effect, playbackRate } = animation;
    if (effect === null || playbackRate === 0) continue;
    if (Number.isFinite(effect.getComputedTiming().endTime)) animation.finish();
    else animation.cancel();
  }
}
