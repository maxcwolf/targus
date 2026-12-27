import type { ReactElement } from 'react';

import { PathText } from './PathText.tsx';
import './StoryTitle.css';

export interface StoryTitleProps {
  /** Its component, folders included: "Buttons/Icon Button". */
  readonly component: string;
  /** The story's own name, with its variant where the page is about one. */
  readonly name: string;
}

/**
 * The heading of a story's page: "Buttons/Icon Button : Primary". The two are apart for the
 * stylesheet, which cuts the component short before the name: that says which story this is.
 */
export function StoryTitle({ component, name }: StoryTitleProps): ReactElement {
  const folders = component.slice(0, component.lastIndexOf('/') + 1);
  return (
    <h1 className="story-title" title={`${component} : ${name}`}>
      <span className="story-component">
        {folders === '' ? null : (
          <span className="title-folders">
            <PathText text={folders} />
          </span>
        )}
        {component.slice(folders.length)}
      </span>
      {' : '}
      <span className="story-name">{name}</span>
    </h1>
  );
}
