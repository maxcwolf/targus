import type { StoryListing } from './stories.ts';

/** A folder or a component of the sidebar. A title may name both: "Card" beside "Card/Header". */
export interface TreeNode<Entry extends StoryListing = StoryListing> {
  /** The title so far, "Forms/Card": what tells one node from another. */
  readonly path: string;
  /** Its last part, "Card". */
  readonly name: string;
  /** The component's own stories; none for a folder. */
  readonly stories: readonly Entry[];
  readonly children: readonly TreeNode<Entry>[];
}

/**
 * How deep the tree goes; a longer title loses the folders right above its component. Titles come
 * from whoever publishes, and one of thousands of slashes must not overflow what walks the tree.
 */
const maxDepth = 12;

/** The paths of the nodes a component is under, itself last: "A/B" gives "A" and "A/B". */
export function pathsTo(title: string): string[] {
  const parts = title.split('/').map((part) => part.trim());
  const folders = parts.slice(0, -1).slice(0, maxDepth - 1);
  return [...folders.map((_, index) => parts.slice(0, index + 1).join('/')), parts.join('/')];
}

/** Storybook's tree of the stories: titles split on "/", in the order they first arrive. */
export function storyTree<Entry extends StoryListing>(
  entries: readonly Entry[],
): TreeNode<Entry>[] {
  interface Draft extends TreeNode<Entry> {
    readonly stories: Entry[];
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
export function componentsOf<Entry extends StoryListing>(
  nodes: readonly TreeNode<Entry>[],
): TreeNode<Entry>[] {
  return nodes.flatMap((node) => [
    ...(node.stories.length > 0 ? [node] : []),
    ...componentsOf(node.children),
  ]);
}
