import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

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
  readonly comments?: 'open';
}): ReactElement {
  const [snapshotId, ...others] = props.snapshotIds;
  if (snapshotId === undefined || others.length > 0) return <strong>{props.name}</strong>;
  return (
    <Link
      to="/builds/$buildId/snapshots/$snapshotId"
      params={{ buildId: props.buildId, snapshotId }}
      search={{ filter: 'all', comments: props.comments }}
    >
      {props.name}
    </Link>
  );
}

/** The decisions of one banner, each with its story and a button to dismiss it. */
function Failures(props: {
  readonly snapshots: readonly Snapshot[];
  readonly failures: readonly FailedDecision[];
  readonly onDismiss: (failure: FailedDecision) => void;
  readonly children: (failure: FailedDecision, name: string) => ReactNode;
}): ReactElement {
  return (
    <ul className="banner-list">
      {props.failures.map((failure) => {
        const name = nameOf(failure, props.snapshots);
        return (
          <li key={failure.id}>
            {props.children(failure, name)}{' '}
            <Button
              size="small"
              aria-label={`Dismiss ${name}`}
              onClick={() => {
                props.onDismiss(failure);
              }}
            >
              Dismiss
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Every decision in this build that the API rejected, on the build page and on every
 * snapshot page, so a failure is seen even after the reviewer has moved on. Each names its
 * story and links to it; it stays until dismissed or until that story is decided again. The
 * story itself still reads as before the decision, since only a success updates the cache.
 * A denial that was stored without its reason is listed apart: only the reason is missing.
 */
export function FailedDecisions({ buildId, snapshots }: FailedDecisionsProps): ReactElement | null {
  const { failures, unexplained, dismiss } = useFailedDecisions(buildId, snapshots);
  const list = { snapshots, onDismiss: dismiss };
  return (
    <>
      {failures.length === 0 ? null : (
        <Banner tone="error" role="alert" label="Failed decisions">
          <p>
            <strong>Decisions not saved.</strong> These stories keep their previous review:
          </p>
          <Failures {...list} failures={failures}>
            {({ snapshotIds, decision, error }, name) => (
              <>
                <Subject buildId={buildId} snapshotIds={snapshotIds} name={name} />:{' '}
                {decisionNames[decision]} failed. {error.message}
              </>
            )}
          </Failures>
        </Banner>
      )}
      {unexplained.length === 0 ? null : (
        <Banner tone="error" role="alert" label="Reasons not saved">
          <Failures {...list} failures={unexplained}>
            {({ snapshotIds }, name) => (
              <>
                <Subject buildId={buildId} snapshotIds={snapshotIds} name={name} comments="open" />{' '}
                is denied, but without your reason. It is still in the box under its comments.
              </>
            )}
          </Failures>
        </Banner>
      )}
    </>
  );
}
