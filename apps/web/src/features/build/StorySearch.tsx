import { useNavigate, useRouterState } from '@tanstack/react-router';
import { type ReactElement, useState } from 'react';

import { SearchInput } from '../../components/SearchInput.tsx';
import { validateFilterSearch } from './filters.ts';

/** The `?q=` in the address: what to look for in the stories' names. Empty without one. */
export function useStoryQuery(): string {
  return useRouterState({ select: (state) => validateFilterSearch(state.location.search).q ?? '' });
}

/**
 * The search box of a build's stories. What is typed goes into the address, so it survives opening
 * a story and coming back; while someone is typing the box keeps their text, which is ahead of it.
 */
export function StorySearch(): ReactElement {
  const navigate = useNavigate();
  const query = useStoryQuery();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div
      className="story-search"
      onBlur={() => {
        setDraft(null);
      }}
    >
      <SearchInput
        label="Find stories"
        value={draft ?? query}
        onChange={(text) => {
          setDraft(text);
          void navigate({
            to: '.',
            search: (search) => ({ ...search, q: text.trim() === '' ? undefined : text }),
            replace: true,
            resetScroll: false,
          });
        }}
      />
    </div>
  );
}
