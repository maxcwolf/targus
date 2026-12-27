import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView, RefetchNotice } from '../errors/index.ts';
import { DeleteSection } from './DeleteSection.tsx';
import { GeneralSection } from './GeneralSection.tsx';
import { NotificationsSection } from './NotificationsSection.tsx';
import { TokensSection } from './TokensSection.tsx';
import { useSettings } from './useSettings.ts';
import './settings.css';

function ReadOnlyNotice(props: {
  readonly reason: string;
  readonly checking: boolean;
  readonly onCheck: () => void;
}): ReactElement {
  return (
    <Banner
      role="status"
      action={
        <Button size="small" busy={props.checking} onClick={props.onCheck}>
          Check again
        </Button>
      }
    >
      You can read these settings but not change them: {props.reason}.
    </Banner>
  );
}

/** `/projects/$projectId/settings`: every member reads them, whoever can push changes them. */
export function SettingsPage({ projectId }: { readonly projectId: string }): ReactElement {
  const settings = useSettings(projectId);
  if (settings.isPending) return <Skeleton label="Loading settings…" rows={6} />;
  // Only a failed first load replaces the page; a failed refetch keeps what was typed.
  if (settings.isLoadingError) return <ErrorView error={settings.error} missing="project" />;
  const { project, defaultMaxDiffPixels, readOnlyReason } = settings.data;
  const readOnly = readOnlyReason !== null;
  return (
    <div className="settings-page">
      <PageTitle parts={['Settings', project.name]} />
      <RefetchNotice error={settings.error} />
      <header className="page-header">
        <h1 className="page-title">Settings</h1>
        <p className="mono muted">{project.repo}</p>
      </header>
      {readOnly ? (
        <ReadOnlyNotice
          reason={readOnlyReason}
          checking={settings.isFetching}
          onCheck={() => {
            void settings.refetch();
          }}
        />
      ) : null}
      <GeneralSection {...{ project, defaultMaxDiffPixels, readOnly }} />
      <TokensSection projectId={projectId} readOnly={readOnly} />
      <NotificationsSection project={project} readOnly={readOnly} />
      <DeleteSection project={project} readOnly={readOnly} />
    </div>
  );
}
