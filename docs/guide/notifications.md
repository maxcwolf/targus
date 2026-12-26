# Notifications

targus can tell a Slack channel, a server of your own and the pull request what became of a build.
Set it up under **Settings**, **Notifications**. Changing it needs write access to the repository, as
the [other settings](project-settings.md) do. A project can have 5 Slack channels and webhooks together.

## What is sent

| Event              | Sent when                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------- |
| Needs review       | A build found changes nobody has decided on, and they are not the ones you were last told of |
| Failed             | Stories failed to render, or the run did not finish                                          |
| Approved or denied | The last change of a build was approved, or the first one was denied                         |
| Comments           | Somebody [commented](review.md#comments) on a story, or answered. Not ticked to begin with   |

You are told once. A push that brings the same changes as the one before sends nothing, and neither do
builds without changes, a decision that was taken back, runs with `--filter` or `--limit`, or changes of
a [quarantined](review.md#flaky-stories) story.

If you capture several devices or platforms, each has a build of its own. A Slack channel hears of a commit as
a whole: a story that changed, or failed, on several of them is told once, by the first, and "approved" comes when none of
them waits for a review any more. A webhook gets the news of every build.

If a message cannot be delivered, targus tries again after 1 minute, 10 minutes, 1 hour and 3 hours, unless
the server refused it. When something else happened meanwhile, you get only the newest message, or none if
there is nothing left to do.
The list in the settings shows how the last delivery ended. A message that fails never fails a build or
a review.

## Slack

1. Choose **Add Slack channel**, and in the window that opens **Create the app in Slack**. Slack asks for a
   workspace and shows an app named "targus" that can do nothing but post to a channel.
2. In the app's settings open **Incoming Webhooks** and turn it on.
3. Choose **Add New Webhook**, pick the channel, and copy the URL that starts with
   `https://hooks.slack.com/services/`.
4. Paste it in targus, name the channel, and choose **Add channel**. targus sends a test message first, and stores the URL
   only if Slack took it.

For a second channel, add another webhook to the same Slack app.

Whoever has the URL can post to the channel, so targus never shows it again. To move the messages to
another channel, remove the entry and add a new one.

## Comments on pull requests

Turn on **Comment on pull requests**. targus comments the first time a build of the pull request finds
something, and from then on edits that one comment: it has a row for each platform and target, which
says what the check on the commit says. Runs with `--filter` or `--limit` do not change it. Turned off, comments that are there stay as they are.

The comment is written by the targus GitHub App, which needs the permission "Pull requests: read and
write". If it does not have it, the settings say what is missing and who has to do it: often an owner of the
GitHub org has to accept the new permission first. The check on the commit works without it.

## Webhooks

A webhook gets each message as JSON, in a `POST` to an address of yours. The address must start with
`https://`, use the standard port and have a public name: no IP address, and nothing that only your own
network knows.

```json
{
  "type": "build.needs_review",
  "timestamp": "2026-12-26T10:00:00.000Z",
  "data": {
    "project": { "id": "…", "name": "storefront", "repo": "example-org/storefront" },
    "build": {
      "id": "…",
      "number": 128,
      "url": "https://targus.example.com/builds/…",
      "branch": "feat/new-header",
      "sha": "4f1c…",
      "prNumber": 41,
      "platform": "ios",
      "target": "dark",
      "status": "pending",
      "ciUrl": "https://github.com/example-org/storefront/actions/runs/1",
      "hasBaseline": true,
      "counts": { "changed": 9, "new": 2, "removed": 1, "error": 0 },
      "pendingCount": 12
    },
    "stories": [{ "title": "Components/Header", "name": "Default" }],
    "storyCount": 12,
    "componentCount": 7
  }
}
```

`stories` names at most three; `storyCount` says how many there are. `hasBaseline` is `false` when there was
nothing to compare the build with, so that every story is new. What else is in `data` depends on the
`type`:

| `type`               | Also in `data`                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `build.needs_review` | `componentCount`                                                                             |
| `build.failed`       | `outcome`: `stories_failed` or `unfinished`                                                  |
| `build.reviewed`     | `outcome`: `approved` or `denied`; `by`, a GitHub login; `reason`, or `null`                 |
| `comment.added`      | `comment`: its `url`, `author` and `body`                                                    |
| `webhook.test`       | Only `project` and `events`, the events the webhook asks for                                 |

Fields may be added later, so ignore the ones you do not know. There are no pictures in it: the links
open targus, which asks for a sign-in.

Answer with any 2xx status within 5 seconds, and do slow work afterwards. A redirect counts as a failure.
A message can arrive twice: both then have the same `webhook-id`.

### Check that a message is from targus

targus shows a secret once, when you add the webhook. It signs each message with it as
[Standard Webhooks](https://www.standardwebhooks.com) describes, for which there are libraries in most
languages. Without one, in Node:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

/** `headers` with lower-case names, and `body` as the text that arrived, not parsed and written again. */
export function isFromTargus(secret, headers, body) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  // A message that was recorded and sent again later is refused.
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false;
  const key = Buffer.from(secret.replace('whsec_', ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
  return String(headers['webhook-signature'])
    .split(' ')
    .filter((signature) => signature.startsWith('v1,'))
    .map((signature) => Buffer.from(signature.slice('v1,'.length), 'base64'))
    .some((given) => given.length === expected.length && timingSafeEqual(given, expected));
}
```

If the secret got lost or known, remove the webhook and add it again.

## When no message arrives

| The settings say                                            | What to do                                                                                         |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Nothing sent yet                                            | Nothing it asks for has happened. **Send test** in its menu tries it now                           |
| Slack no longer knows this webhook                          | Somebody removed the app or the webhook in Slack. Remove the entry and add a new one               |
| The channel is archived or gone                             | Add a webhook for another channel                                                                  |
| The server redirected                                       | Use the address it redirects to                                                                    |
| No answer within 5 seconds, or the server answered 5xx      | Look at the receiving server. targus tries again by itself                                         |
| The server answered 4xx                                     | The receiver refused the message, for example because it checks the signature with an old secret   |
