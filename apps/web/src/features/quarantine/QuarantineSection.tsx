import { Link } from '@tanstack/react-router';
import {
  type Build,
  looksFlaky,
  type Quarantine,
  type Snapshot,
  type StoryFlakiness,
} from '@targus/core/browser';
import { type ReactElement, useEffect, useRef, useState } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { quarantinedBy } from '../../components/format.ts';
import { useLogin } from '../auth/index.ts';
import { fullStoryName } from '../build/index.ts';
import { ActionError } from '../errors/index.ts';
import { ChangeReasonDialog, QuarantineDialog } from './QuarantineDialog.tsx';
import { Reason } from './Reason.tsx';
import { flakySigns, steadiness } from './steadiness.ts';
import { useFlakiness, useSetQuarantine } from './useQuarantine.ts';
import { otherVariants, quarantinedTogether, releaseLabel, variantNames } from './variants.ts';
import './quarantine.css';

/** Where the mark in the snapshot's bar leads. */
export const quarantineSectionId = 'quarantine';

export interface QuarantineSectionProps {
  readonly build: Build;
  /** All of the build's, to know the story's other variants. */
  readonly snapshots: readonly Snapshot[];
  readonly snapshot: Snapshot;
}

/** The story decides checks: whether it looks fit to, and the way to stop it. */
function Offer(props: {
  readonly flakiness: StoryFlakiness | undefined;
  readonly onOpen: () => void;
}): ReactElement {
  const { flakiness, onOpen } = props;
  const button = (
    <Button size="small" onClick={onOpen}>
      Quarantine…
    </Button>
  );
  if (flakiness !== undefined && looksFlaky(flakiness)) {
    return (
      <Banner tone="warning" action={button}>
        <strong>This story looks flaky.</strong> {flakySigns(flakiness)} Quarantine it to stop it
        from holding checks back while you fix it.
      </Banner>
    );
  }
  return (
    <div className="quarantine-offer">
      <p className="muted">Keep a flaky story from holding checks back.</p>
      {button}
    </div>
  );
}

/** Who quarantined the story, when and why, and the way back. */
function Quarantined(props: {
  readonly quarantine: Quarantine;
  readonly variants: readonly string[];
  readonly projectId: string;
  readonly flakiness: StoryFlakiness | undefined;
  readonly busy: boolean;
  readonly onEdit: () => void;
  readonly onRelease: () => void;
}): ReactElement {
  const { quarantine, variants, projectId, flakiness } = props;
  const isOwn = useLogin() === quarantine.by.login;
  const lately = flakiness === undefined ? null : steadiness(flakiness);
  return (
    <>
      <Banner
        action={
          <div className="quarantine-buttons">
            {isOwn ? <Button onClick={props.onEdit}>Edit reason</Button> : null}
            <ConfirmButton
              label="Release"
              confirmLabel={releaseLabel(variants)}
              tooltip="Let it decide checks again"
              variant="secondary"
              busy={props.busy}
              onConfirm={props.onRelease}
            />
          </div>
        }
      >
        <Reason reason={quarantine.reason} />
        <p>
          {quarantinedBy(quarantine)}
          {variants.length > 1 ? `, in ${variantNames(variants)}` : ''}. The story is still
          captured, but does not hold checks back.
        </p>
      </Banner>
      <p className="muted">
        {lately === null ? null : <>{lately} </>}
        <Link to="/projects/$projectId/quarantine" params={{ projectId }}>
          All quarantined stories
        </Link>
      </p>
    </>
  );
}

/** Changes the story's quarantine; `changes` counts how often, `asking` is for the reason. */
function useChange({ build, snapshot }: QuarantineSectionProps) {
  const [asking, setAsking] = useState(false);
  const [changes, setChanges] = useState(0);
  const { projectId, id: buildId } = build;
  const target = { projectId, buildId, snapshotId: snapshot.id, storyId: snapshot.storyId };
  const change = useSetQuarantine(target, () => {
    setAsking(false);
    setChanges((count) => count + 1);
  });
  const ask = (): void => {
    change.reset();
    setAsking(true);
  };
  const stop = (): void => {
    change.reset();
    setAsking(false);
  };
  return { change, changes, asking, ask, stop };
}

type Changing = ReturnType<typeof useChange>;

/** Says that somebody else was first, when the reason that was given is not the story's now. */
function FirstReason({ change }: Pick<Changing, 'change'>) {
  const given = change.variables?.reason;
  const kept = change.data?.quarantine;
  if (given === undefined || !kept || kept.reason === given) return null;
  return (
    <p role="status" className="muted">
      {kept.by.login} had quarantined it already, so that reason stays.
    </p>
  );
}

/** What asks for a reason: the first one, or a better one. */
function AskReason(props: QuarantineSectionProps & Changing): ReactElement {
  const { snapshots, snapshot, change, stop } = props;
  const dialog = { busy: change.isPending, error: change.error, onClose: stop };
  return snapshot.quarantine === undefined ? (
    <QuarantineDialog
      story={fullStoryName(snapshot)}
      others={otherVariants(snapshots, snapshot)}
      onQuarantine={change.mutate}
      {...dialog}
    />
  ) : (
    <ChangeReasonDialog reason={snapshot.quarantine.reason} onChange={change.mutate} {...dialog} />
  );
}

/** Quarantining the story of a snapshot and releasing it. Render it keyed by the snapshot. */
export function QuarantineSection(props: QuarantineSectionProps): ReactElement {
  const { build, snapshots, snapshot } = props;
  const { quarantine } = snapshot;
  const heading = useRef<HTMLHeadingElement>(null);
  const changing = useChange(props);
  const { change, changes, asking, ask } = changing;
  const flakiness = useFlakiness(snapshot.id).data;
  // The button that was pressed is gone with the state it was for.
  useEffect(() => {
    if (changes > 0) heading.current?.focus();
  }, [changes]);
  return (
    <section id={quarantineSectionId} className="quarantine-section" aria-label="Quarantine">
      <h2 ref={heading} tabIndex={-1} className="section-label">
        {quarantine === undefined ? 'Quarantine' : 'Quarantined'}
      </h2>
      <FirstReason change={change} />
      {quarantine === undefined ? (
        <Offer flakiness={flakiness} onOpen={ask} />
      ) : (
        <Quarantined
          {...{ quarantine, flakiness }}
          projectId={build.projectId}
          variants={quarantinedTogether(snapshots, snapshot)}
          busy={change.isPending}
          onEdit={ask}
          onRelease={() => {
            change.mutate(null);
          }}
        />
      )}
      {asking ? (
        <AskReason {...props} {...changing} />
      ) : (
        <ActionError what="Could not release the story" error={change.error} />
      )}
    </section>
  );
}
