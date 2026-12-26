import { findBelow, propsOf, topOf, type TreeNode } from './story-tree.ts';

// Helpers for a story's play function on a device (ADR 0047). The on-device Storybook runs play
// functions when `reactNative: { playFn: true }` is set, but gives them no `canvas` and no
// `userEvent`: there is no DOM. These helpers find an element of the story in React's rendered
// tree and call its handler. That is the component's own `onPress`, not a touch on the screen.

/** The props that can name an element, in the order they are tried. */
const nameProps = ['accessibilityLabel', 'aria-label', 'testID', 'placeholder'] as const;

/** The enabled element named `name` that has the handler `handler`, as that handler. */
function handlerOf(
  node: TreeNode,
  name: string,
  handler: string,
): ((...args: unknown[]) => unknown) | null {
  const props = propsOf(node);
  if (props === null || Reflect.get(props, 'disabled') === true) return null;
  if (!nameProps.some((key) => Reflect.get(props, key) === name)) return null;
  const found: unknown = Reflect.get(props, handler);
  return typeof found === 'function' ? (found as (...args: unknown[]) => unknown) : null;
}

/** What a play function can do to its story on a device. */
export interface DeviceActions {
  /**
   * Call the `onPress` of the element named `name`: its `accessibilityLabel`, `aria-label` or
   * `testID`. Waits for the story to be mounted and the element to be there.
   */
  press(name: string): Promise<void>;
  /**
   * Call the `onChangeText` of the text input named `name` (as for `press`, or its
   * `placeholder`) with `text`. The input shows the text only if the story keeps it in state and
   * passes it back as `value`.
   */
  changeText(name: string, text: string): Promise<void>;
}

export interface OnDeviceOptions {
  /** How long an action waits for its element, in milliseconds (default 2000). */
  readonly timeoutMs?: number;
}

// This package is compiled without DOM or Node types; React Native, like both, has the timer.
declare function setTimeout(callback: () => void, ms: number): unknown;

const turnMs = 16;
const defaultTimeoutMs = 2000;

const nextTurn = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function perform(
  storyId: string,
  name: string,
  handler: string,
  args: readonly unknown[],
  timeoutMs: number,
): Promise<void> {
  // Counted in turns, not read from the clock: a capture may run with the date frozen.
  const turns = Math.ceil(timeoutMs / turnMs);
  for (let turn = 0; ; turn += 1) {
    const top = topOf(storyId);
    const node =
      top === undefined
        ? null
        : findBelow(top, (below) => handlerOf(below, name, handler) !== null);
    const call = node === null ? null : handlerOf(node, name, handler);
    if (call !== null) {
      call(...args);
      // Let React render what the handler changed before the next action looks at the tree.
      await nextTurn(0);
      return;
    }
    if (turn >= turns) {
      const why =
        top === undefined
          ? 'the story was not mounted'
          : `no element named "${name}" has ${handler}`;
      throw new Error(`${why} within ${String(timeoutMs)} ms (story ${storyId})`);
    }
    await nextTurn(turnMs);
  }
}

/**
 * The actions for the story a play function belongs to: `onDevice(context).press('Save')`.
 * `context` is the play function's own argument; only its `id` is read.
 */
export function onDevice(
  context: { readonly id: string },
  { timeoutMs = defaultTimeoutMs }: OnDeviceOptions = {},
): DeviceActions {
  return {
    press: (name) => perform(context.id, name, 'onPress', [], timeoutMs),
    changeText: (name, text) => perform(context.id, name, 'onChangeText', [text], timeoutMs),
  };
}
