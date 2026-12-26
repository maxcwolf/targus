import type { ReactElement } from 'react';

/** What Slack fills its "Create app" form with: an app that can post to one channel. */
const manifest = {
  display_information: { name: 'targus' },
  features: { bot_user: { display_name: 'targus' } },
  oauth_config: { scopes: { bot: ['incoming-webhook'] } },
};

export const slackAppUrl = `https://api.slack.com/apps?${new URLSearchParams({
  new_app: '1',
  manifest_json: JSON.stringify(manifest),
}).toString()}`;

/** Where Slack lists the apps somebody may change. */
const slackAppsUrl = 'https://api.slack.com/apps';

function SlackLink(props: { readonly href: string; readonly children: string }): ReactElement {
  return (
    <a href={props.href} target="_blank" rel="noreferrer">
      {props.children}
    </a>
  );
}

/**
 * How to get the address of a Slack channel. A manifest cannot turn webhooks on, so it is steps.
 * `another`: the project has a channel, whose app in Slack can have a second webhook.
 */
export function SlackSteps({ another }: { readonly another: boolean }): ReactElement {
  return (
    <ol className="slack-steps">
      {another ? (
        <li>
          <SlackLink href={slackAppsUrl}>Open the targus app</SlackLink> you have in Slack, or{' '}
          <SlackLink href={slackAppUrl}>create one</SlackLink> (both open a new tab).
        </li>
      ) : (
        <li>
          <SlackLink href={slackAppUrl}>Create the app in Slack</SlackLink> (opens a new tab).
        </li>
      )}
      <li>
        Open <strong>Incoming Webhooks</strong> and turn it on{another ? ' if it is off' : ''}.
      </li>
      <li>
        Choose <strong>Add New Webhook</strong>, pick a channel, and paste its URL here.
      </li>
    </ol>
  );
}
