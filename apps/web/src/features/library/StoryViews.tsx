import type { ReactElement, ReactNode } from 'react';

import { Tabs } from '../../components/Tabs.tsx';
import type { StoryViewId } from './stories.ts';

/** One way to look at the story. Only the one that is active is on the page. */
export interface StoryView {
  readonly id: StoryViewId;
  readonly label: string;
  /** The view's own controls, at the right end of the toolbar. */
  readonly tools?: ReactNode;
  readonly content: ReactNode;
  /** It has the whole window to itself. */
  readonly fullScreen?: boolean;
}

export interface StoryViewsProps {
  /** The views this story has. */
  readonly views: readonly StoryView[];
  /** The one of them to show. */
  readonly view: StoryView;
  readonly onSelect: (view: StoryViewId) => void;
  /** What to know about the story, whichever view is on. */
  readonly notice?: ReactNode;
}

/**
 * Storybook's canvas: a toolbar, and one view of the story under it. The tabs that switch between
 * the views are only there when there is a choice.
 */
export function StoryViews({ views, view, onSelect, notice }: StoryViewsProps): ReactElement {
  return (
    <div className="story-canvas">
      <div className="canvas-toolbar" role="toolbar" aria-label="Canvas">
        {views.length > 1 ? (
          <Tabs label="View" segmented items={views} active={view.id} onSelect={onSelect} />
        ) : null}
        <div className="canvas-tools">{view.tools}</div>
      </div>
      {notice}
      {view.content}
    </div>
  );
}
