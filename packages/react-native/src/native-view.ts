import { read } from './native-module.ts';
import { propsOf, type TreeNode } from './story-tree.ts';

// What the new architecture's view manager knows of the native views of a story, and can change.

/** Call a function of the new architecture's view manager; false when there is none. */
export function fabric(name: string, ...args: readonly unknown[]): boolean {
  const manager = read(globalThis, 'nativeFabricUIManager');
  const method = read(manager, name);
  if (typeof method !== 'function') return false;
  Reflect.apply(method, manager, args);
  return true;
}

/** What the view manager knows a native view by. */
export function handleOf(view: TreeNode): unknown {
  return read(read(view, 'stateNode'), 'node');
}

/** Where a native view is in the window, in points. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

const nowhere: Box = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };

/** React Native answers before `measure` returns, so what is measured in one go fits together. */
export function boxOf(view: TreeNode): Box {
  let box = nowhere;
  const handle = handleOf(view);
  if (handle === undefined) return box;
  type Answer = (
    x: number,
    y: number,
    width: number,
    height: number,
    left: number,
    top: number,
  ) => void;
  const answer: Answer = (_x, _y, width, height, left, top) => {
    box = { left, top, width, height, right: left + width, bottom: top + height };
  };
  fabric('measure', handle, answer);
  return box;
}

/** One value of a `style` prop: a list of styles, one in another, of which the last one wins. */
function valueIn(style: unknown, key: string): unknown {
  if (!Array.isArray(style)) return read(style, key);
  return style.map((item: unknown) => valueIn(item, key)).findLast((value) => value !== undefined);
}

export const styleOf = (view: TreeNode, key: string): unknown =>
  valueIn(read(propsOf(view), 'style'), key);

/** The view itself: React makes a new `stateNode` for it whenever it renders it again. */
export function identityOf(view: TreeNode): unknown {
  const stateNode = read(view, 'stateNode');
  return read(stateNode, 'canonical') ?? stateNode;
}
