import { nativeModule, read } from './native-module.ts';
import { topOf, viewsBelow } from './story-tree.ts';

// This package is compiled without DOM or Node types; React Native, like both, has the timer.
declare function setTimeout(callback: () => void, ms: number): unknown;

/** The native view behind React Native's `Image`. */
const imageView = 'RCTImageView';

/** How long a story waits for its images. Less than the CLI waits for the story. */
const defaultTimeoutMs = 5000;

interface RemoteImage {
  readonly uri: string;
  readonly headers: unknown;
}

/** The sources in an image view's `source`, one or a list, that come over the network. */
function remoteSources(source: unknown): RemoteImage[] {
  return (Array.isArray(source) ? source : [source]).flatMap((item: unknown) => {
    const uri = read(item, 'uri');
    if (typeof uri !== 'string' || !/^https?:/i.test(uri)) return [];
    return [{ uri, headers: read(item, 'headers') ?? {} }];
  });
}

function imagesOf(storyId: string): RemoteImage[] {
  const top = topOf(storyId);
  if (top === undefined) return [];
  return viewsBelow(top, (name) => name === imageView).flatMap((props) =>
    remoteSources(read(props, 'source')),
  );
}

/**
 * Ask React Native's image loader for the image, as the view did a moment ago: it answers when
 * the image has arrived, or rejects when it cannot.
 */
async function load(loader: object, { uri, headers }: RemoteImage): Promise<void> {
  const getSize = read(loader, 'getSizeWithHeaders');
  if (typeof getSize !== 'function') return;
  await (Reflect.apply(getSize, loader, [uri, headers]) as Promise<unknown>);
}

/**
 * Wait until the story's remote images have loaded or failed, those that only show up meanwhile
 * too, or until `timeoutMs` has passed (ADR 0062). Answers how many are missing then: they failed, or
 * are still loading. `null` when the story has none, so that nothing waits.
 */
export function imagesLoaded(
  storyId: string,
  timeoutMs: number = defaultTimeoutMs,
): Promise<number> | null {
  const loader = nativeModule('ImageLoader');
  if (typeof loader !== 'object' || loader === null || imagesOf(storyId).length === 0) return null;
  const asked = new Set<string>();
  let loaded = 0;
  const loadOne = async (image: RemoteImage): Promise<void> => {
    await load(loader, image);
    loaded += 1;
  };
  const loadNew = async (): Promise<void> => {
    const images = imagesOf(storyId).filter(({ uri }) => !asked.has(uri));
    if (images.length === 0) return;
    for (const { uri } of images) asked.add(uri);
    await Promise.allSettled(images.map(loadOne));
    await loadNew();
  };
  const tooLong = new Promise<void>((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
  return Promise.race([loadNew(), tooLong]).then(() => asked.size - loaded);
}
