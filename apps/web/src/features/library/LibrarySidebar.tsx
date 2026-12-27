import {
  type CSSProperties,
  type ReactElement,
  type RefObject,
  useEffect,
  useId,
  useRef,
} from 'react';

import { CaretIcon } from '../../components/icons.tsx';
import { SearchInput } from '../../components/SearchInput.tsx';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import type { StoryListing } from './stories.ts';
import type { TreeNode } from './tree.ts';
import type { OpenNodes } from './useOpenNodes.ts';
import './LibrarySidebar.css';

export interface LibrarySidebarProps {
  readonly place: LibraryPlace;
  /** The stories matching the search, as a tree. */
  readonly tree: readonly TreeNode[];
  /** Those that this library has no capture of, as a tree of their own. */
  readonly webOnly: readonly TreeNode[];
  /** The story on screen; undefined on the overview. */
  readonly currentId: string | undefined;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly openNodes: OpenNodes;
}

type TreeProps = Omit<LibrarySidebarProps, 'tree' | 'webOnly' | 'onQuery'>;

/** How far a row is indented: one step per folder it is in. */
function indent(depth: number): CSSProperties {
  return { '--depth': String(depth) } as CSSProperties;
}

function StoryRow(props: {
  readonly place: LibraryPlace;
  readonly entry: StoryListing;
  readonly current: boolean;
  readonly depth: number;
}): ReactElement {
  const { place, entry, current, depth } = props;
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (current) row.current?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  const count = entry.variants.length;
  return (
    <li ref={row} style={indent(depth)}>
      <LibraryLink
        place={place}
        story={entry.storyId}
        current={current}
        className={current ? 'sidebar-link current' : 'sidebar-link'}
      >
        <span className="sidebar-name">{entry.name}</span>
        {count > 1 ? (
          <span className="variant-count">
            {count}
            <span className="sr-only"> variants</span>
          </span>
        ) : null}
      </LibraryLink>
    </li>
  );
}

function NodeName(props: {
  readonly node: TreeNode;
  readonly open: boolean;
  /** Undefined while searching: every match is shown then, so there is nothing to close. */
  readonly onToggle: (() => void) | undefined;
}): ReactElement {
  const { node, open, onToggle } = props;
  const className = node.stories.length > 0 ? 'tree-node component' : 'tree-node';
  if (onToggle === undefined) return <span className={className}>{node.name}</span>;
  return (
    <button type="button" className={className} aria-expanded={open} onClick={onToggle}>
      <CaretIcon />
      <span className="sidebar-name">{node.name}</span>
    </button>
  );
}

function Branch(props: TreeProps & { readonly node: TreeNode; readonly depth: number }) {
  const { node, depth, place, currentId, query, openNodes } = props;
  const searching = query.trim() !== '';
  const open = searching || openNodes.isOpen(node);
  return (
    <li style={indent(depth)}>
      <NodeName
        node={node}
        open={open}
        onToggle={
          searching
            ? undefined
            : () => {
                openNodes.toggle(node);
              }
        }
      />
      {open ? (
        <ul>
          {node.stories.map((entry) => (
            <StoryRow
              key={entry.storyId}
              place={place}
              entry={entry}
              current={entry.storyId === currentId}
              depth={depth + 1}
            />
          ))}
          {node.children.map((child) => (
            <Branch key={child.path} {...props} node={child} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The list, which starts at its top again when another search is typed: the best match is there. */
function useTopOfMatches(query: string): RefObject<HTMLElement | null> {
  const list = useRef<HTMLElement>(null);
  const searched = useRef(query);
  useEffect(() => {
    if (list.current !== null && searched.current !== query) list.current.scrollTop = 0;
    searched.current = query;
  }, [query]);
  return list;
}

/** Storybook's sidebar: a search box, then folders and components that open on their stories. */
export function LibrarySidebar(props: LibrarySidebarProps): ReactElement {
  const { tree, webOnly, onQuery, ...rest } = props;
  const { place, currentId, query } = rest;
  const overview = currentId === undefined;
  const webOnlyId = useId();
  const list = useTopOfMatches(query);
  return (
    <nav ref={list} className="sidebar library-sidebar" aria-label="Library stories">
      <div className="sidebar-search">
        <SearchInput label="Find stories" value={query} onChange={onQuery} />
      </div>
      <LibraryLink
        place={place}
        story={undefined}
        at={currentId}
        current={overview}
        className={overview ? 'sidebar-link current' : 'sidebar-link'}
      >
        <span className="sidebar-name">All stories</span>
      </LibraryLink>
      {tree.length + webOnly.length === 0 ? <p className="tree-empty">No match</p> : null}
      <ul className="tree">
        {tree.map((node) => (
          <Branch key={node.path} {...rest} node={node} depth={0} />
        ))}
      </ul>
      {webOnly.length > 0 ? (
        <section aria-labelledby={webOnlyId}>
          <h2 id={webOnlyId} className="tree-heading">
            Not captured here
          </h2>
          <ul className="tree">
            {webOnly.map((node) => (
              <Branch key={node.path} {...rest} node={node} depth={0} />
            ))}
          </ul>
        </section>
      ) : null}
    </nav>
  );
}
