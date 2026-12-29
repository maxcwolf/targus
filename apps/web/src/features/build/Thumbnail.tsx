import type { Snapshot } from '@targus/core/browser';
import { type ReactElement, useState } from 'react';

import { thumbnailUrl } from '../../api-client/index.ts';

/**
 * A small picture of the story in its row: the new capture, or the baseline of a story that was
 * removed or skipped. It only helps to recognise the story, so a picture that is missing or fails
 * to load leaves an empty frame, and it has no text of its own beside the story's name.
 */
export function Thumbnail(props: {
  readonly projectId: string;
  readonly snapshot: Snapshot;
}): ReactElement {
  const { projectId, snapshot } = props;
  const [failed, setFailed] = useState(false);
  const { state, imageHash, baselineHash } = snapshot;
  const gone = state === 'removed' || state === 'skipped';
  const hash = gone ? baselineHash : imageHash;
  return (
    <span className={gone ? 'row-thumb gone' : 'row-thumb'}>
      {hash === null || failed ? null : (
        <img
          src={thumbnailUrl(projectId, hash)}
          alt=""
          loading="lazy"
          decoding="async"
          width={36}
          height={44}
          onError={() => {
            setFailed(true);
          }}
        />
      )}
    </span>
  );
}
