import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { apiError, apiState, server } from '../../test/msw.ts';
import { createdSecret, webhook } from '../../test/notifications-api.ts';
import { renderApp } from '../../test/render.tsx';
import { type SettingsState, stubSettingsApi } from '../../test/settings-api.ts';

const path = '*/api/projects/project-1';
const slackUrl = 'https://hooks.slack.com/services/T0/B0/not-a-real-one';

/** The Notifications part of the settings page, on the stub API. */
async function openNotifications(state: Partial<SettingsState> = {}) {
  const api = stubSettingsApi(state);
  renderApp('/projects/project-1/settings');
  const section = within(await screen.findByRole('region', { name: 'Notifications' }));
  const slack = within(await section.findByRole('region', { name: 'Slack' }));
  const webhooks = within(section.getByRole('region', { name: 'Webhooks' }));
  return { api, section, slack, webhooks };
}

type Region = Awaited<ReturnType<typeof openNotifications>>['slack'];

const press = (within: Pick<Region, 'getByRole'>, name: string) => {
  fireEvent.click(within.getByRole('button', { name }));
};

/** Open the menu of the webhook `name` and choose `action`. */
function choose(region: Region, name: string, action: string): void {
  press(region, `Actions for ${name}`);
  fireEvent.click(region.getByRole('menuitem', { name: action }));
}

/** A text field of the dialog that is open. */
const field = (name: string) => within(screen.getByRole('dialog')).getByRole('textbox', { name });

const type = (label: string, value: string) => {
  fireEvent.change(field(label), { target: { value } });
};

/** Leave no event chosen in the dialog that is open. */
function untickAll(): void {
  for (const box of screen.getAllByRole('checkbox', { checked: true })) fireEvent.click(box);
}

describe('adding a Slack channel', () => {
  it('says how to get the URL, and stores it once Slack took a message', async () => {
    const { api, slack } = await openNotifications();
    press(slack, 'Add Slack channel');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a Slack channel' }));

    const create = dialog.getByRole('link', { name: 'Create the app in Slack' });
    const { origin, searchParams } = new URL(create.getAttribute('href') ?? '');
    expect(origin).toBe('https://api.slack.com');
    expect(searchParams.get('manifest_json')).toContain('"incoming-webhook"');
    expect(dialog.getByRole('textbox', { name: 'Webhook URL' })).toHaveFocus();
    expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
      'placeholder',
      '#design-review',
    );
    expect(dialog.getByRole('checkbox', { name: /^Comments/ })).not.toBeChecked();

    type('Webhook URL', ` ${slackUrl} `);
    type('Name', '#design');
    fireEvent.click(dialog.getByRole('checkbox', { name: /^Failed/ }));
    press(dialog, 'Add channel');

    expect(await slack.findByText('Sent a test message to “#design”.')).toBeInTheDocument();
    const events = ['build.needs_review', 'build.reviewed'];
    const body = { kind: 'slack', name: '#design', url: slackUrl, events };
    expect(api.calls).toEqual([['POST webhook', body]]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(slack.getByRole('listitem')).toHaveTextContent(
      /^#design hooks\.slack\.com.*Needs review, Approved or denied.*Last message sent Nov 4, 2026/,
    );
  });
});

describe('adding another Slack channel', () => {
  it('does not offer comments where nobody can write one', async () => {
    apiState.features = { ...apiState.features, comments: false };
    const { slack } = await openNotifications();
    press(slack, 'Add Slack channel');

    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(screen.queryByRole('checkbox', { name: /^Comments/ })).not.toBeInTheDocument();
  });

  it('starts from the app that is there, and needs no name', async () => {
    const { api, slack } = await openNotifications({ webhooks: [webhook({ id: '#design' })] });
    press(slack, 'Add Slack channel');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a Slack channel' }));

    expect(dialog.getByRole('link', { name: 'Open the targus app' })).toHaveAttribute(
      'href',
      'https://api.slack.com/apps',
    );
    expect(dialog.getByRole('link', { name: 'create one' })).toBeInTheDocument();
    type('Webhook URL', slackUrl);
    type('Name', ' ');
    press(dialog, 'Add channel');

    expect(await slack.findByText('Sent a test message to “Slack”.')).toBeInTheDocument();
    expect(api.calls).toMatchObject([['POST webhook', { name: 'Slack' }]]);
  });
});

describe('a Slack URL that does not work', () => {
  it('says at the URL why Slack does not take it, and stores nothing', async () => {
    const { slack } = await openNotifications();
    const refusal = 'Slack does not know this webhook. Copy its URL again.';
    server.use(http.post(`${path}/webhooks`, () => apiError(400, 'bad_request', refusal)));
    press(slack, 'Add Slack channel');
    type('Webhook URL', slackUrl);
    press(screen, 'Add channel');

    const url = field('Webhook URL');
    await waitFor(() => {
      expect(url).toHaveAccessibleDescription(refusal);
    });
    expect(url).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    press(screen, 'Cancel');
    expect(slack.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('does not send what cannot work', async () => {
    const { api, slack } = await openNotifications();
    press(slack, 'Add Slack channel');
    type('Webhook URL', 'https://example.com/hook');
    untickAll();
    press(screen, 'Add channel');

    expect(field('Webhook URL')).toHaveAccessibleDescription(
      'A Slack webhook starts with https://hooks.slack.com/services/.',
    );
    expect(screen.getByText('Choose at least one.')).toBeInTheDocument();
    expect(api.calls).toEqual([]);
  });
});

describe('adding a webhook', () => {
  it('names it after its host, and shows its secret until it is stored', async () => {
    const { api, webhooks } = await openNotifications({ failTestsWith: ['http_500', null] });
    press(webhooks, 'Add webhook');
    type('URL', 'https://hook.example.com/targus?key=1');
    expect(field('Name')).toHaveValue('hook.example.com');
    press(within(screen.getByRole('dialog')), 'Add webhook');

    const heading = await webhooks.findByRole('heading', { name: /“hook\.example\.com” added/ });
    expect(heading).toHaveFocus();
    expect(webhooks.getByLabelText('Signing secret')).toHaveTextContent(createdSecret);
    expect(webhooks.queryByRole('button', { name: 'Add webhook' })).not.toBeInTheDocument();

    press(webhooks, 'Send test');
    expect(
      await webhooks.findByText(
        'The test message did not reach “hook.example.com”. The server answered 500.',
      ),
    ).toBeInTheDocument();
    press(webhooks, 'Send test');
    expect(
      await webhooks.findByText('Sent a test message to “hook.example.com”.'),
    ).toBeInTheDocument();
    expect(api.calls).toHaveLength(3);

    press(webhooks, 'I have stored it');
    expect(screen.queryByText(createdSecret)).not.toBeInTheDocument();
    expect(webhooks.getByRole('heading', { name: 'Webhooks' })).toHaveFocus();
    expect(webhooks.getByRole('button', { name: 'Add webhook' })).toBeInTheDocument();
  });
});

describe('a webhook that is not added', () => {
  it('needs a name, and says why it could not be added', async () => {
    const { webhooks } = await openNotifications();
    press(webhooks, 'Add webhook');
    type('URL', 'https://hook.example.com/');
    type('Name', ' ');
    const add = () => {
      press(within(screen.getByRole('dialog')), 'Add webhook');
    };
    add();
    expect(field('Name')).toHaveAccessibleDescription('Enter a name, to tell the webhooks apart.');

    server.use(http.post(`${path}/webhooks`, () => apiError(403, 'forbidden', 'not allowed')));
    type('Name', 'Bot');
    add();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not add it: not allowed');
  });

  it('is not offered to a project that has the most it may have', async () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => webhook({ id }));
    const { section } = await openNotifications({ webhooks: five });

    expect(section.queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
    expect(section.getAllByText(/can have 5 Slack channels and webhooks/)).toHaveLength(2);
  });
});

const failed = webhook({
  ...{ id: 'w1', kind: 'generic', name: 'Bot', maskedUrl: 'hook.example.com' },
  lastDelivery: { ok: false, code: 'timeout', at: '2026-11-03T10:00:00Z' },
});

describe('a webhook in the list', () => {
  it('can be told from another one on the same host', async () => {
    const host = { kind: 'generic', name: 'hook.example.com' } as const;
    const { webhooks } = await openNotifications({
      webhooks: [
        webhook({ id: 'a', ...host, maskedUrl: 'hook.example.com/…am-a' }),
        webhook({ id: 'b', ...host, maskedUrl: 'hook.example.com/…am-b' }),
        webhook({ id: 'c', ...host, maskedUrl: 'hook.example.com' }),
      ],
    });

    const [a, b, c] = webhooks.getAllByRole('listitem');
    expect(a).toHaveTextContent(/^hook\.example\.com\/…am-a/);
    expect(b).toHaveTextContent(/^hook\.example\.com\/…am-b/);
    expect(c).toHaveTextContent(/^hook\.example\.comNeeds review/);
    const menu = webhooks.getByRole('button', { name: 'Actions for hook.example.com/…am-b' });
    expect(menu).toBeInTheDocument();
  });

  it('says why the last message did not arrive', async () => {
    const { webhooks } = await openNotifications({ webhooks: [failed, webhook({ id: 'S' })] });

    expect(webhooks.getByRole('listitem')).toHaveTextContent(
      /Last message failed Nov 3, 2026.*: No answer within 5 seconds\./,
    );
  });

  it('gets a test message from its menu', async () => {
    const { api, webhooks } = await openNotifications({ webhooks: [failed] });
    // Slow enough to be seen; the stub's own handler then answers.
    server.use(http.post(`${path}/webhooks/w1/test`, () => delay(100), { once: true }));
    choose(webhooks, 'Bot', 'Send test');

    expect(await webhooks.findByText('Sending a test message…')).toBeInTheDocument();
    expect(await webhooks.findByText('Sent a test message to “Bot”.')).toBeInTheDocument();
    expect(webhooks.getByText(/^Last message sent/)).toBeInTheDocument();
    expect(api.calls).toEqual([['TEST webhook', 'w1']]);

    server.use(http.post(`${path}/webhooks/w1/test`, () => apiError(404, 'not_found', 'gone')));
    choose(webhooks, 'Bot', 'Send test');
    expect(await webhooks.findByRole('alert')).toHaveTextContent(
      'Could not send a test message: gone',
    );
  });
});

describe('changing a webhook', () => {
  it('changes its name and what it is told', async () => {
    const { api, webhooks } = await openNotifications({ webhooks: [failed] });
    choose(webhooks, 'Bot', 'Edit');
    const save = () => {
      press(within(screen.getByRole('dialog')), 'Save changes');
    };
    type('Name', '');
    untickAll();
    save();
    expect(screen.getByText('Choose at least one.')).toBeInTheDocument();
    expect(field('Name')).toBeInvalid();

    type('Name', 'Our bot');
    fireEvent.click(screen.getByRole('checkbox', { name: /^Failed/ }));
    save();

    expect(await webhooks.findByText('Our bot')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const change = { name: 'Our bot', events: ['build.failed'] };
    expect(api.calls).toEqual([['PATCH webhook', 'w1', change]]);
  });

  it('removes it after asking', async () => {
    const { api, webhooks } = await openNotifications({ webhooks: [failed] });
    choose(webhooks, 'Bot', 'Remove');
    press(screen, 'Cancel');
    expect(api.calls).toEqual([]);

    choose(webhooks, 'Bot', 'Remove');
    press(within(screen.getByRole('dialog', { name: 'Remove “Bot”?' })), 'Remove');

    expect(await webhooks.findByText('“Bot” is removed.')).toBeInTheDocument();
    expect(webhooks.queryByRole('listitem')).not.toBeInTheDocument();
    expect(webhooks.getByRole('heading', { name: 'Webhooks' })).toHaveFocus();
    expect(api.calls).toEqual([['DELETE webhook', 'w1']]);
  });
});

describe('the notifications of a project', () => {
  it('can be read, and not changed, without write access', async () => {
    const { section } = await openNotifications({
      readOnlyReason: 'changing this project needs write access',
      webhooks: [webhook({ id: 'S' })],
    });

    expect(section.getByRole('listitem')).toHaveTextContent('Nothing sent yet.');
    expect(section.queryByRole('button')).not.toBeInTheDocument();
    expect(section.getByRole('switch')).toBeDisabled();
  });

  it('can be loaded again when they could not be', async () => {
    stubSettingsApi();
    const down = () => apiError(500, 'internal', 'Internal Server Error');
    server.use(http.get(`${path}/notifications`, down, { once: true }));
    renderApp('/projects/project-1/settings');
    const section = within(await screen.findByRole('region', { name: 'Notifications' }));

    expect(await section.findByRole('alert')).toHaveTextContent('Could not load the notifications');
    press(section, 'Try again');
    expect(await section.findByRole('button', { name: 'Add webhook' })).toBeInTheDocument();
  });
});
