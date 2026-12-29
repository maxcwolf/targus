import type { ProjectSettings } from '@targus/core/browser';
import { type ReactElement, useEffect, useRef, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { TextField } from '../../components/TextField.tsx';
import { ActionError } from '../errors/index.ts';
import { SettingsSection } from './SettingsSection.tsx';
import { useDeleteProject } from './useSettings.ts';

function WhatGoes(): ReactElement {
  return (
    <>
      <p>
        Its builds, baselines, library and tokens disappear from targus for everyone, and CI can no
        longer publish. You cannot undo this. The repository on GitHub stays as it is.
      </p>
      <p>
        If GitHub requires the targus check on pull requests, remove that rule too, or they can no
        longer be merged.
      </p>
    </>
  );
}

interface DeleteDialogProps {
  readonly project: ProjectSettings;
  readonly onClose: () => void;
}

/** Says what goes, and lets only someone who types the repository's name go on. */
function DeleteDialog({ project, onClose }: DeleteDialogProps): ReactElement {
  const remove = useDeleteProject(project.id);
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLInputElement>(null);
  // An effect, since opening the dialog puts focus on its title.
  useEffect(() => {
    field.current?.focus();
  }, []);
  const matches = typed.trim() === project.repo;
  const close = (): void => {
    if (!remove.isPending) onClose();
  };
  return (
    <Dialog title={`Delete ${project.name}?`} onClose={close}>
      <form
        className="settings-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (matches && !remove.isPending) remove.mutate(typed.trim());
        }}
      >
        <WhatGoes />
        <TextField
          ref={field}
          label={
            <>
              Type <span className="mono">{project.repo}</span> to confirm
            </>
          }
          value={typed}
          readOnly={remove.isPending}
          onChange={setTyped}
        />
        <ActionError what="Could not delete the project" error={remove.error} />
        <div className="settings-actions">
          <Button type="submit" variant="danger" disabled={!matches} busy={remove.isPending}>
            {remove.isPending ? 'Deleting…' : 'Delete project'}
          </Button>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export interface DeleteSectionProps {
  readonly project: ProjectSettings;
  readonly readOnly: boolean;
}

/** The way to delete the project, behind a dialog. */
export function DeleteSection({ project, readOnly }: DeleteSectionProps): ReactElement | null {
  const [open, setOpen] = useState(false);
  // A dialog that is open stays: the server has the last word, and gives its reason there.
  if (readOnly && !open) return null;
  return (
    <SettingsSection title="Delete project">
      <p className="muted">
        Removes the project from targus, with its builds, baselines and tokens. The repository can
        have a new project afterwards, which starts from nothing.
      </p>
      <div className="settings-actions">
        <Button
          variant="danger"
          onClick={() => {
            setOpen(true);
          }}
        >
          Delete project…
        </Button>
      </div>
      {open ? (
        <DeleteDialog
          project={project}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </SettingsSection>
  );
}
