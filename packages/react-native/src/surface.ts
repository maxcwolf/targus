import type { CaptureChannel } from './capture-support.ts';
import { imagesLoaded } from './images-loaded.ts';
import { read } from './native-module.ts';
import { boxOf, fabric, handleOf, identityOf, styleOf } from './native-view.ts';
import {
  findBelow,
  onScreen,
  propsOf,
  topOf,
  viewName,
  viewsAround,
  whenStoryMounts,
  type TreeNode,
} from './story-tree.ts';
import { Survey } from './survey.ts';

// Gives the story on screen a taller surface than the screen, moves it up, and measures how much
// of it is still hidden (ADR 0071). Nothing here runs until the CLI asks. It is not behind
// `isTargus()`, which is false on Android.

/** The CLI asks for a height and a place, and the app answers what it then measures. */
export const surfaceQueryEvent = 'targus/surface';
export const surfaceEvent = 'targus/surfaceMeasured';

declare function requestAnimationFrame(callback: () => void): unknown;

const noFabric = "the app is not on React Native's new architecture";
const noStory = 'the story is not on screen';
const noContainer = "Storybook's story container was not found";

/** Storybook's native views around a story. In some versions they are one and the same. */
interface Container {
  /** The outer one, which gets the height and is moved. */
  readonly outer: TreeNode;
  /** The inner one, which cuts the story off. */
  readonly inner: TreeNode;
  /** The topmost native view of the app. */
  readonly window: TreeNode;
}

function containerOf(storyId: string): Container | string {
  const top = topOf(storyId);
  if (top === undefined) return noStory;
  const around = viewsAround(top);
  const named = around.filter((view) => read(propsOf(view), 'testID') === storyId);
  const [nearest] = named;
  const inner = nearest === undefined ? null : onScreen(nearest);
  const outer = named.at(-1);
  const window = around.at(-1);
  if (inner === null || outer === undefined || window === undefined) return noContainer;
  return { outer, inner, window };
}

/** The views that wait above or below the screen, as the story was last seen in its own height. */
let closed: readonly TreeNode[] = [];

function measure({ outer, inner, window }: Container, request: Request) {
  const box = boxOf(outer);
  const isOwn = request.height === null;
  const survey = new Survey(box, isOwn ? null : new Set(closed.map(identityOf)));
  survey.look(inner);
  if (isOwn) closed = survey.waiting;
  const { lists, below, above, modal } = survey;
  const { width, height } = boxOf(window);
  return {
    window: { width, height },
    container: { y: box.top + request.offset, width: box.width, height: box.height },
    lists,
    below,
    above,
    modal,
  };
}

/** A keyboard would be in every picture of a tall story, and a caret in some. */
function blurInputs(inner: TreeNode): void {
  findBelow(inner, (node) => {
    if (viewName(node)?.includes('TextInput') === true) {
      fabric('dispatchCommand', handleOf(node), 'blur', []);
    }
    return false;
  });
}

/** What Storybook's container has been changed to. It is one for all stories, and keeps it. */
let changed: { readonly handle: unknown; readonly height: number; readonly offset: number } | null =
  null;

/** A sheet that waits right below the screen would lie over the page once that is higher. */
function showClosed(isShown: boolean): void {
  for (const view of closed) {
    const own = styleOf(view, 'opacity');
    const opacity = isShown ? (typeof own === 'number' ? own : 1) : 0;
    fabric('setNativeProps', handleOf(view), { opacity });
  }
}

/** Put Storybook's container back as it was. */
function reset(): void {
  if (changed === null) return;
  const { handle } = changed;
  changed = null;
  fabric('setNativeProps', handle, { minHeight: 0, transform: [{ translateY: 0 }] });
  showClosed(true);
}

function change({ outer, inner }: Container, height: number, offset: number): void {
  if (changed === null) showClosed(false);
  blurInputs(inner);
  const handle = handleOf(outer);
  changed = { handle, height, offset };
  fabric('setNativeProps', handle, { minHeight: height, transform: [{ translateY: -offset }] });
}

/** Until React Native has drawn what was changed. */
const twoFrames = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });

interface Request {
  readonly storyId: string;
  /** `null` for the story's own. */
  readonly height: number | null;
  readonly offset: number;
  readonly awaitImages: boolean;
}

function requestOf(payload: unknown): Request {
  const height = read(payload, 'height');
  return {
    storyId: String(read(payload, 'storyId')),
    height: typeof height === 'number' ? height : null,
    offset: Number(read(payload, 'offset') ?? 0),
    awaitImages: read(payload, 'awaitImages') === true,
  };
}

/** Show the story at a height and a place; false when it was there already. */
function move(container: Container, { height, offset }: Request): boolean {
  if (height === null || (changed?.height === height && changed.offset === offset)) return false;
  change(container, height, offset);
  return true;
}

const couldNot = (error: string) => ({ error, ofStory: error === noStory });

/** Wait for the images if that is asked for, and answer how many are missing then. */
async function imagesFor({ storyId, awaitImages }: Request) {
  if (!awaitImages) return {};
  const missingImages = (await imagesLoaded(storyId)) ?? 0;
  await twoFrames();
  return { missingImages };
}

/** Do what is asked, and say what is still hidden then. */
async function present(request: Request) {
  if (typeof read(read(globalThis, 'nativeFabricUIManager'), 'measure') !== 'function') {
    return couldNot(noFabric);
  }
  const isPutBack = request.height === null && changed !== null;
  // Also when the story is gone, as one is that has thrown: the container is that of the next.
  if (isPutBack) reset();
  const container = containerOf(request.storyId);
  if (typeof container === 'string') return couldNot(container);
  if (move(container, request) || isPutBack) await twoFrames();
  const images = await imagesFor(request);
  const drawn = containerOf(request.storyId);
  return typeof drawn === 'string' ? couldNot(drawn) : { ...measure(drawn, request), ...images };
}

async function answer(channel: CaptureChannel, payload: unknown): Promise<void> {
  const result = await present(requestOf(payload)).catch((error: unknown) => ({
    error: String(error),
    ofStory: true,
  }));
  channel.emit(surfaceEvent, { requestId: read(payload, 'requestId'), answer: result });
}

const answering = new WeakSet<CaptureChannel>();

/**
 * Answer the CLI over `resolve`'s channel. Called for every story, since the channel may be
 * replaced; does its work once. The container is put back when another story mounts, for a CLI that
 * went away in between.
 */
export function answerSurface(resolve: () => CaptureChannel | undefined): void {
  const channel = resolve();
  if (channel?.on === undefined || answering.has(channel)) return;
  answering.add(channel);
  whenStoryMounts(() => {
    reset();
    closed = [];
  });
  channel.on(surfaceQueryEvent, (payload) => {
    void answer(channel, payload);
  });
}
