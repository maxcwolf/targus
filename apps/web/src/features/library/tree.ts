import type { StoryEntry } from './stories.ts';

/** A folder or a component of the sidebar. A title may name both: "Card" beside "Card/Header". */
export interface TreeNode {
  /** The title so far, "Forms/Card": what tells one node from another. */
  readonly path: string;
  /** Its last part, "Card". */
  readonly name: string;
  /** The component's own stories; none for a folder. */
  readonly stories: readonly StoryEntry[];
  readonly children: readonly TreeNode[];
}

/** The paths of the nodes a component is under, itself last: "A/B" gives "A" and "A/B". */
export function pathsTo(title: string): string[] {
  const parts = title.split('/').map((part) => part.trim());
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

/** Storybook's tree of the stories: titles split on "/", in the order they first arrive. */
export function storyTree(entries: readonly StoryEntry[]): TreeNode[] {
  interface Draft extends TreeNode {
    readonly stories: StoryEntry[];
    readonly children: Draft[];
  }
  const roots: Draft[] = [];
  for (const entry of entries) {
    let siblings = roots;
    let node: Draft | undefined;
    for (const path of pathsTo(entry.title)) {
      node = siblings.find((sibling) => sibling.path === path);
      if (node === undefined) {
        node = { path, name: path.slice(path.lastIndexOf('/') + 1), stories: [], children: [] };
        siblings.push(node);
      }
      siblings = node.children;
    }
    node?.stories.push(entry);
  }
  return roots;
}

/** Every node that has stories of its own, from top to bottom. */
export function componentsOf(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) => [
    ...(node.stories.length > 0 ? [node] : []),
    ...componentsOf(node.children),
  ]);
}
