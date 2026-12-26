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
}

export interface StoryViewsProps {
  /** The views this story has, the first being the one to open on. */
  readonly views: readonly [StoryView, ...StoryView[]];
  readonly active: StoryViewId | undefined;
  readonly onSelect: (view: StoryViewId) => void;
}

/**
 * Storybook's canvas: a toolbar, and one view of the story under it. The tabs that switch between
 * the views are only there when there is a choice.
 */
export function StoryViews({ views, active, onSelect }: StoryViewsProps): ReactElement {
  const view = views.find(({ id }) => id === active) ?? views[0];
  return (
    <div className="story-canvas">
      <div className="canvas-toolbar" role="toolbar" aria-label="Canvas">
        {views.length > 1 ? (
          <Tabs label="View" segmented items={views} active={view.id} onSelect={onSelect} />
        ) : null}
        <div className="canvas-tools">{view.tools}</div>
      </div>
      {view.content}
    </div>
  );
}
