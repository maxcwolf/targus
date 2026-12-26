import type { ProjectSettings } from '@targus/core/browser';
import { type ReactElement, type SubmitEvent, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { LeaveGuard } from '../../components/LeaveGuard.tsx';
import { TextField } from '../../components/TextField.tsx';
import { ActionError } from '../errors/index.ts';
import {
  changesIn,
  errorsIn,
  type FieldErrors,
  fieldsOf,
  type GeneralFields,
} from './general-form.ts';
import { SettingsSection } from './SettingsSection.tsx';
import { useSaveSettings } from './useSettings.ts';

export interface GeneralSectionProps {
  readonly project: ProjectSettings;
  readonly defaultMaxDiffPixels: number;
  readonly readOnly: boolean;
}

interface FieldsProps {
  readonly fields: GeneralFields;
  readonly errors: FieldErrors;
  readonly readOnly: boolean;
  readonly defaultMaxDiffPixels: number;
  readonly onChange: (edit: Partial<GeneralFields>) => void;
}

function Fields(props: FieldsProps): ReactElement {
  const { fields, errors, readOnly, defaultMaxDiffPixels, onChange } = props;
  /** What every field shares; a field's `name` is how `focusFirstError` finds it. */
  const field = (name: keyof GeneralFields) => ({
    name,
    readOnly,
    value: fields[name],
    error: errors[name],
    onChange: (value: string) => {
      onChange({ [name]: value });
    },
  });
  return (
    <>
      <TextField {...field('name')} label="Name" maxLength={100} />
      <TextField
        {...field('defaultBranch')}
        label="Default branch"
        maxLength={255}
        hint="The branch that pull requests are merged into. The library shows its stories."
      />
      <TextField
        {...field('maxDiffPixels')}
        label="Allowed differing pixels"
        inputMode="numeric"
        placeholder={`${defaultMaxDiffPixels} (default)`}
        hint={
          <>
            A story needs review when more of its pixels than this differ from its baseline. A few
            absorb rendering noise. A high number also hides real changes: on a phone screenshot, a
            small dot is already about 400 pixels. A build that is running while you save a new
            number fails, and has to be run again.
          </>
        }
      />
    </>
  );
}

function focusFirstError(form: HTMLFormElement, errors: FieldErrors): void {
  const [first] = Object.keys(errors);
  const field = first === undefined ? null : form.elements.namedItem(first);
  if (field instanceof HTMLElement) field.focus();
}

/** What is typed in the form, what of it can be saved, and the save. */
function useGeneralForm(project: ProjectSettings, readOnly: boolean) {
  const save = useSaveSettings(project.id);
  // Only what was typed, so a refresh of the page's data updates the rest and loses nothing.
  const [edits, setEdits] = useState<Partial<GeneralFields>>({});
  const [checked, setChecked] = useState(false);
  const stored = fieldsOf(project);
  const fields = readOnly ? stored : { ...stored, ...edits };
  const errors = errorsIn(fields);
  const changes = changesIn(fields, project);

  const edit = (typed: Partial<GeneralFields>): void => {
    save.reset();
    setEdits({ ...edits, ...typed });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (changes === null || save.isPending) return;
    setChecked(true);
    if (Object.keys(errors).length > 0) {
      focusFirstError(event.currentTarget, errors);
      return;
    }
    save.mutate(changes, {
      onSuccess: () => {
        setEdits({});
        setChecked(false);
      },
    });
  };
  // A field is not marked wrong while it is typed in for the first time.
  const shownErrors = checked && !readOnly ? errors : {};
  return { fields, errors: shownErrors, unchanged: changes === null, save, edit, submit };
}

/** The project's name, default branch and pixel limit, saved together. */
export function GeneralSection(props: GeneralSectionProps): ReactElement {
  const { project, defaultMaxDiffPixels, readOnly } = props;
  const { fields, errors, unchanged, save, edit, submit } = useGeneralForm(project, readOnly);
  return (
    <SettingsSection title="General">
      <form className="settings-form" noValidate onSubmit={submit}>
        <Fields
          fields={fields}
          errors={errors}
          readOnly={readOnly || save.isPending}
          defaultMaxDiffPixels={defaultMaxDiffPixels}
          onChange={edit}
        />
        <ActionError what="Could not save the settings" error={save.error} />
        {readOnly ? null : (
          <div className="settings-actions">
            <Button
              type="submit"
              variant="primary"
              busy={save.isPending}
              // Not `disabled`: it has focus when the save it started leaves nothing to save.
              aria-disabled={unchanged || save.isPending ? true : undefined}
            >
              {save.isPending ? 'Saving…' : 'Save changes'}
            </Button>
            <span role="status" className="muted">
              {save.isSuccess ? 'Saved' : ''}
            </span>
          </div>
        )}
      </form>
      <LeaveGuard
        active={!unchanged && !save.isPending}
        title="Leave without saving?"
        leaveLabel="Leave"
      >
        What you changed under General is not saved yet.
      </LeaveGuard>
    </SettingsSection>
  );
}
