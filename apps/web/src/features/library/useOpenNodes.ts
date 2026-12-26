import { useState } from 'react';

import type { StoryEntry } from './stories.ts';
import { pathsTo, type TreeNode } from './tree.ts';

export interface OpenNodes {
  readonly isOpen: (node: TreeNode) => boolean;
  readonly toggle: (node: TreeNode) => void;
}

type Choices = ReadonlyMap<string, boolean>;

type Story = Pick<StoryEntry, 'storyId' | 'title'>;

function withPathOpen(choices: Choices, story: Story | undefined): Choices {
  if (story === undefined) return choices;
  return new Map([...choices, ...pathsTo(story.title).map((path) => [path, true] as const)]);
}

/**
 * Which nodes of the sidebar are open. As in Storybook, folders start open and components closed,
 * and opening a story opens the way to it, which then stays open. Kept by the page, not by the
 * sidebar, because on a small screen the sidebar is a drawer that comes and goes.
 */
export function useOpenNodes(current: Story | undefined): OpenNodes {
  const [shownId, setShownId] = useState(current?.storyId);
  const [choices, setChoices] = useState(() => withPathOpen(new Map(), current));
  if (shownId !== current?.storyId) {
    setShownId(current?.storyId);
    setChoices(withPathOpen(choices, current));
  }
  const isOpen = (node: TreeNode): boolean => choices.get(node.path) ?? node.children.length > 0;
  return {
    isOpen,
    toggle: (node) => {
      setChoices(new Map([...choices, [node.path, !isOpen(node)]]));
    },
  };
}
