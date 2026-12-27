import { Component, type ReactNode } from 'react';

// What a story has on screen, read from React's rendered tree: this package does not import
// `react-native`, and the tree says which native views a story is made of (ADR 0047).

/** The mounted `StoryTree` of each story, by story id. */
const mounted = new Map<string, StoryTree>();

/** Told after a story has mounted. */
const mountListeners = new Set<() => void>();

export function whenStoryMounts(listener: () => void): void {
  mountListeners.add(listener);
}

/** The story will be mounted anew: whoever looks for it from now on waits for the new one. */
export function forgetStory(storyId: string): void {
  mounted.delete(storyId);
}

export interface StoryTreeProps {
  readonly storyId: string;
  readonly children?: ReactNode;
}

/**
 * Wraps the story inside `withTargus` and records that it is mounted. A play function starts
 * before React has rendered its story, while the story before it is still on screen, so the
 * helpers wait for their own story's tree here. A class, because a class instance leads to its
 * place in React's tree.
 */
export class StoryTree extends Component<StoryTreeProps> {
  override componentDidMount(): void {
    this.remember();
  }

  override componentDidUpdate(previous: StoryTreeProps): void {
    if (previous.storyId === this.props.storyId) return;
    this.forget(previous.storyId);
    this.remember();
  }

  override componentWillUnmount(): void {
    this.forget(this.props.storyId);
  }

  override render(): ReactNode {
    return this.props.children ?? null;
  }

  private remember(): void {
    mounted.set(this.props.storyId, this);
    for (const listener of mountListeners) listener();
  }

  private forget(storyId: string): void {
    if (mounted.get(storyId) === this) mounted.delete(storyId);
  }
}

/** A node of React's rendered tree (a fiber). Read through `Reflect`: it has no public type. */
export type TreeNode = object;

function nodeAt(node: TreeNode, key: string): TreeNode | null {
  const value: unknown = Reflect.get(node, key);
  return typeof value === 'object' && value !== null ? value : null;
}

function stateNodeOf(node: TreeNode): unknown {
  return Reflect.get(node, 'stateNode');
}

/** The first node under `top`, depth first, that `matches`; `top` itself is not looked at. */
export function findBelow(top: TreeNode, matches: (node: TreeNode) => boolean): TreeNode | null {
  const stack: TreeNode[] = [];
  const push = (node: TreeNode | null): void => {
    if (node !== null) stack.push(node);
  };
  push(nodeAt(top, 'child'));
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (matches(node)) return node;
    push(nodeAt(node, 'sibling'));
    push(nodeAt(node, 'child'));
  }
  return null;
}

/**
 * The copy of `node` in the tree that is on screen. React keeps two copies of a tree, and a node
 * that was reached from below may be in the one that is not current, whose props are a render
 * behind, so it is looked up again from the root's current tree.
 */
export function onScreen(node: TreeNode): TreeNode | null {
  let top = node;
  for (let above = nodeAt(node, 'return'); above !== null; above = nodeAt(above, 'return')) {
    top = above;
  }
  const root = stateNodeOf(top);
  const current = typeof root === 'object' && root !== null ? nodeAt(root, 'current') : null;
  const instance = stateNodeOf(node);
  return current === null ? null : findBelow(current, (below) => stateNodeOf(below) === instance);
}

function currentNodeOf(instance: StoryTree): TreeNode | null {
  const node = nodeAt(instance, '_reactInternals');
  return node === null ? null : onScreen(node);
}

/** The current node of the mounted story `storyId`; undefined when it is not mounted. */
export function topOf(storyId: string): TreeNode | undefined {
  const tree = mounted.get(storyId);
  return tree === undefined ? undefined : (currentNodeOf(tree) ?? undefined);
}

export function propsOf(node: TreeNode): object | null {
  const props: unknown = Reflect.get(node, 'memoizedProps');
  return typeof props === 'object' && props !== null ? props : null;
}

/** The name of the native view that `node` is; null for a component of React's. */
export function viewName(node: TreeNode): string | null {
  const name: unknown = Reflect.get(node, 'type');
  return typeof name === 'string' ? name : null;
}

/** The native views right below `node`, in order, whatever components stand in between. */
export function viewsIn(node: TreeNode): readonly TreeNode[] {
  const views: TreeNode[] = [];
  for (let child = nodeAt(node, 'child'); child !== null; child = nodeAt(child, 'sibling')) {
    if (viewName(child) === null) views.push(...viewsIn(child));
    else views.push(child);
  }
  return views;
}

/** The native views `node` is in, the nearest first. Each may be the copy that is not current. */
export function viewsAround(node: TreeNode): readonly TreeNode[] {
  const around: TreeNode[] = [];
  for (let above = nodeAt(node, 'return'); above !== null; above = nodeAt(above, 'return')) {
    if (viewName(above) !== null) around.push(above);
  }
  return around;
}

/** The native views below `top` that `matches` picks by their name and props. */
export function viewsBelow(
  top: TreeNode,
  matches: (name: string, props: object) => boolean,
): readonly object[] {
  const found: object[] = [];
  findBelow(top, (node) => {
    const name = viewName(node);
    const props = propsOf(node);
    if (name !== null && props !== null && matches(name, props)) found.push(props);
    return false;
  });
  return found;
}

/** The current node of every mounted story: one, but for a moment while it changes. */
export function mountedTops(): readonly TreeNode[] {
  return [...mounted.values()].flatMap((tree) => currentNodeOf(tree) ?? []);
}
