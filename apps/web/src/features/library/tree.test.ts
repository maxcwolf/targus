import { describe, expect, it } from 'vitest';

import { hash } from '../../test/fixtures.ts';
import { type StoryEntry, storyEntries } from './stories.ts';
import { componentsOf, pathsTo, storyTree, type TreeNode } from './tree.ts';

function entries(...stories: readonly (readonly [title: string, name: string])[]): StoryEntry[] {
  return storyEntries(
    stories.map(([title, name]) => ({
      storyId: `${title}--${name}`,
      variant: 'default',
      title,
      name,
      imageHash: hash('1'),
    })),
  );
}

/** The tree as indented lines, stories with a dash. */
function outline(nodes: readonly TreeNode[], indent = ''): string[] {
  return nodes.flatMap(({ name, stories, children }) => [
    `${indent}${name}`,
    ...stories.map((story) => `${indent}  - ${story.name}`),
    ...outline(children, `${indent}  `),
  ]);
}

describe('storyTree', () => {
  it('nests components in the folders of their titles, in the order they arrive', () => {
    const tree = storyTree(
      entries(['UI/Button', 'Primary'], ['Screens/Home', 'Empty'], ['UI/Forms/Field', 'Error']),
    );

    expect(outline(tree)).toEqual([
      'UI',
      '  Button',
      '    - Primary',
      '  Forms',
      '    Field',
      '      - Error',
      'Screens',
      '  Home',
      '    - Empty',
    ]);
  });

  it('gives a title that is a component and a folder both its stories and its children', () => {
    const tree = storyTree(entries(['Card/Header', 'Default'], ['Card', 'Open']));

    expect(outline(tree)).toEqual(['Card', '  - Open', '  Header', '    - Default']);
    expect(componentsOf(tree).map(({ path }) => path)).toEqual(['Card', 'Card/Header']);
  });
});

describe('pathsTo', () => {
  it('lists the folders above a component and the component itself', () => {
    expect(pathsTo('A / B/C')).toEqual(['A', 'A/B', 'A/B/C']);
    expect(pathsTo('Button')).toEqual(['Button']);
  });

  it('ends at a depth nobody uses, or a title of slashes would go on for thousands', () => {
    const title = Array.from({ length: 5000 }, (_, i) => String(i)).join('/');
    const paths = pathsTo(title);

    expect(paths).toHaveLength(12);
    expect(paths.at(-1)).toBe(title);
    expect(componentsOf(storyTree(entries([title, 'Deep'])))).toHaveLength(1);
  });
});
