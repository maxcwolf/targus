import type { CreateProjectTokenResponse } from '@targus/core/browser';
import { type ReactElement, type SubmitEvent, useEffect, useRef, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { TextField } from '../../components/TextField.tsx';
import { ActionError } from '../errors/index.ts';
import { OneTimeToken } from '../onboarding/index.ts';
import { useCreateToken } from './useSettings.ts';

/** The token just made, until the reviewer says they have it. */
function CreatedToken(props: {
  readonly created: CreateProjectTokenResponse;
  readonly onDone: () => void;
}): ReactElement {
  const { created, onDone } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  // The form that had focus has made way for this.
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <div className="new-token">
      <h3 ref={heading} tabIndex={-1}>
        Token “{created.projectToken.name}” created
      </h3>
      <OneTimeToken token={created.token} />
      <Button onClick={onDone}>I have stored it</Button>
    </div>
  );
}

interface NewTokenFormProps {
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly creating: boolean;
  readonly error: Error | null;
  readonly onCreate: (name: string) => void;
}

function NewTokenForm(props: NewTokenFormProps): ReactElement {
  const { name, onName, creating, error, onCreate } = props;
  const [checked, setChecked] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const trimmed = name.trim();
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (creating) return;
    setChecked(true);
    if (trimmed === '') field.current?.focus();
    else onCreate(trimmed);
  };
  return (
    <form className="settings-form new-token" noValidate onSubmit={submit}>
      <TextField
        ref={field}
        label="Name of a new token"
        hint="Where it is used, such as “GitHub Actions”."
        value={name}
        maxLength={100}
        readOnly={creating}
        error={checked && trimmed === '' ? 'Enter a name, to tell the tokens apart.' : undefined}
        onChange={onName}
      />
      <ActionError what="Could not create the token" error={error} />
      <div className="settings-actions">
        <Button type="submit" busy={creating}>
          {creating ? 'Creating…' : 'Create token'}
        </Button>
      </div>
    </form>
  );
}

export interface NewTokenProps {
  readonly projectId: string;
  readonly readOnly: boolean;
  /** The new token is off the page again. */
  readonly onDone: () => void;
}

/** Makes a token, and shows it in place of the form so that a second one cannot push it away. */
export function NewToken({ projectId, readOnly, onDone }: NewTokenProps): ReactElement | null {
  const create = useCreateToken(projectId);
  // Here and not in the form, which is off the page while the reviewer has no write access.
  const [name, setName] = useState('');
  if (create.data) {
    return (
      <CreatedToken
        created={create.data}
        onDone={() => {
          create.reset();
          setName('');
          onDone();
        }}
      />
    );
  }
  if (readOnly) return null;
  return (
    <NewTokenForm
      name={name}
      onName={setName}
      creating={create.isPending}
      error={create.error}
      onCreate={create.mutate}
    />
  );
}
