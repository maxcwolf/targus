import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { plural } from '../../components/format.ts';
import { decisionNames, type FailedDecision, useFailedDecisions } from './decisions.ts';
import { componentTitle, fullStoryName } from './stories.ts';

export interface FailedDecisionsProps {
  readonly buildId: string;
  readonly snapshots: readonly Snapshot[];
}

/** The story a decision was about, or for several: "Button (3 snapshots)". */
function nameOf({ snapshotIds }: FailedDecision, snapshots: readonly Snapshot[]): string {
  const stories = snapshots.filter(({ id }) => snapshotIds.includes(id));
  const [first] = stories;
  if (!first) return plural(snapshotIds.length, 'snapshot');
  if (stories.length === 1) return fullStoryName(first);
  const title = componentTitle(first);
  const count = plural(stories.length, 'snapshot');
  return stories.every((story) => componentTitle(story) === title) ? `${title} (${count})` : count;
}

/** The story, as a link when it is one. */
function Subject(props: {
  readonly buildId: string;
  readonly snapshotIds: readonly string[];
  readonly name: string;
}): ReactElement {
  const [snapshotId, ...others] = props.snapshotIds;
  if (snapshotId === undefined || others.length > 0) return <strong>{props.name}</strong>;
  return (
    <Link
      to="/builds/$buildId/snapshots/$snapshotId"
      params={{ buildId: props.buildId, snapshotId }}
      search={{ filter: 'all' }}
    >
      {props.name}
    </Link>
  );
}

/**
 * Every decision in this build that the API rejected, on the build page and on every
 * snapshot page, so a failure is seen even after the reviewer has moved on. Each names its
 * story and links to it; it stays until dismissed or until that story is decided again. The
 * story itself still reads as before the decision, since only a success updates the cache.
 */
export function FailedDecisions({ buildId, snapshots }: FailedDecisionsProps): ReactElement | null {
  const { failures, dismiss } = useFailedDecisions(buildId, snapshots);
  if (failures.length === 0) return null;
  return (
    <Banner tone="error" role="alert" label="Failed decisions">
      <p>
        <strong>Decisions not saved.</strong> These stories keep their previous review:
      </p>
      <ul className="failed-decisions">
        {failures.map((failure) => {
          const name = nameOf(failure, snapshots);
          return (
            <li key={failure.id}>
              <Subject buildId={buildId} snapshotIds={failure.snapshotIds} name={name} />:{' '}
              {decisionNames[failure.decision]} failed. {failure.error.message}{' '}
              <Button
                size="small"
                aria-label={`Dismiss ${name}`}
                onClick={() => {
                  dismiss(failure);
                }}
              >
                Dismiss
              </Button>
            </li>
          );
        })}
      </ul>
    </Banner>
  );
}
