import { type ReactElement, useState } from 'react';

import { previewSandbox } from './preview-sandbox.ts';
import {
  linkRefreshMs,
  type PublishedStorybook,
  type StorybookEntry,
} from './usePublishedStorybook.ts';
import './storybook.css';

export interface FullStorybookProps {
  readonly storybook: PublishedStorybook;
  /** When the server last gave a link to its files, in milliseconds since the epoch. */
  readonly checkedAt: number;
  /** What it opens on; undefined for its first story. */
  readonly entry: StorybookEntry | undefined;
}

/**
 * The link to load the files by. A new one means that the whole Storybook starts again, so the one
 * it started on stays for as long as it is sure to work until the server is asked again.
 */
function useLastingLink({ storybook, checkedAt }: FullStorybookProps): PublishedStorybook {
  const [used, setUsed] = useState(storybook);
  const msLeft = Date.parse(used.expiresAt) - checkedAt;
  const renew = used.baseUrl !== storybook.baseUrl && msLeft < 2 * linkRefreshMs;
  if (renew) setUsed(storybook);
  return renew ? storybook : used;
}

/** A published Storybook as its team knows it: its own sidebar, toolbar and addons. */
export function FullStorybook(props: FullStorybookProps): ReactElement {
  const { entry } = props;
  const { baseUrl, branch } = useLastingLink(props);
  const search = new URLSearchParams(
    entry ? { path: `/${entry.type === 'docs' ? 'docs' : 'story'}/${entry.id}` } : {},
  );
  const src = `${baseUrl}index.html?${search.toString()}`;
  return (
    <iframe
      key={src}
      className="full-storybook-frame"
      src={src}
      title={`Storybook of ${branch}`}
      {...previewSandbox}
    />
  );
}
