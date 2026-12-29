import type { GetNotificationsResponse, ProjectSettings } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Button } from '../../components/Button.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ActionError, RefetchNotice } from '../errors/index.ts';
import { PullRequestComments } from './PullRequestComments.tsx';
import { SettingsSection } from './SettingsSection.tsx';
import { useNotifications } from './useNotifications.ts';
import { WebhookGroup } from './WebhookGroup.tsx';

interface NotificationsSectionProps {
  readonly project: ProjectSettings;
  readonly readOnly: boolean;
}

function Channels(props: NotificationsSectionProps & GetNotificationsResponse): ReactElement {
  const { project, readOnly, webhooks } = props;
  const group = { projectId: project.id, all: webhooks, readOnly };
  return (
    <>
      <WebhookGroup {...group} kind="slack" title="Slack" addLabel="Add Slack channel">
        Get a message when changes need review.
      </WebhookGroup>
      <WebhookGroup {...group} kind="generic" title="Webhooks" addLabel="Add webhook">
        Send the news of every build as signed JSON to a server of your own.
      </WebhookGroup>
      <PullRequestComments {...{ project, readOnly }} />
    </>
  );
}

/** Who is told of a build: Slack channels, other servers, and its pull request. */
export function NotificationsSection(props: NotificationsSectionProps): ReactElement {
  const query = useNotifications(props.project.id);
  if (query.data !== undefined) {
    return (
      <SettingsSection title="Notifications">
        <RefetchNotice error={query.error} />
        <Channels {...props} webhooks={query.data.webhooks} />
      </SettingsSection>
    );
  }
  return (
    <SettingsSection title="Notifications">
      {query.error === null ? (
        <Skeleton label="Loading notifications…" rows={3} />
      ) : (
        <ActionError
          what="Could not load the notifications"
          error={query.error}
          action={
            <Button size="small" busy={query.isFetching} onClick={() => void query.refetch()}>
              Try again
            </Button>
          }
        />
      )}
    </SettingsSection>
  );
}
