import type { Build, ComponentDoc, StoryDetails } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { fileUrl } from '../../components/format.ts';
import { LoadFailed } from '../../components/LoadFailed.tsx';
import { PathText } from '../../components/PathText.tsx';
import { DocText } from './DocText.tsx';
import { propRows } from './prop-rows.ts';
import { PropsTable } from './PropsTable.tsx';
import { useBuildStories } from './useBuildStories.ts';
import './story-docs.css';

export interface StoryDocsProps {
  /** The build that captured the story. */
  readonly build: Build;
  /** `owner/name` of the project on GitHub; undefined until it is known. */
  readonly repo: string | undefined;
  readonly storyId: string;
}

function About(props: {
  readonly component: ComponentDoc | undefined;
  readonly story: StoryDetails;
  readonly build: Build;
  readonly repo: string | undefined;
}): ReactElement | null {
  const { component, story, build, repo } = props;
  const { sourcePath, play } = story;
  const descriptions = [component?.description, story.description].filter((text) => text != null);
  if (descriptions.length === 0 && sourcePath === null && play === 'none') return null;
  return (
    <>
      <p className="section-label">About</p>
      <div className="story-about">
        {descriptions.map((text, place) => (
          <DocText key={place} text={text} />
        ))}
        {play === 'none' ? null : (
          <p>
            Play function{' '}
            <span className={play === 'failed' ? 'play-failed' : 'play-passed'}>{play}</span>
          </p>
        )}
        {sourcePath === null || repo === undefined ? null : (
          <p>
            <a className="mono" href={fileUrl(repo, build.sha, sourcePath)}>
              <PathText text={sourcePath} />
            </a>
          </p>
        )}
      </div>
    </>
  );
}

/**
 * What is known of a story beside its pictures: what it is, where it is written, how its play
 * function went, and its props. A build of an older CLI has none of it, and says nothing.
 */
export function StoryDocs({ build, repo, storyId }: StoryDocsProps): ReactElement | null {
  const stories = useBuildStories(build.id);
  if (stories.isLoadingError) {
    return (
      <div className="story-docs">
        <p className="section-label">Props</p>
        <LoadFailed what="the props of this story" onRetry={() => void stories.refetch()} />
      </div>
    );
  }
  const story = stories.data?.stories[storyId];
  if (story === undefined) return null;
  const component = stories.data?.components[story.title];
  const rows = propRows(component, story);
  return (
    <section className="story-docs" aria-label="About the story">
      <About {...{ component, story, build, repo }} />
      {rows.length === 0 ? null : (
        <>
          <p className="section-label">Props</p>
          <PropsTable key={storyId} rows={rows} />
        </>
      )}
    </section>
  );
}
