---
'@targus/core': minor
---

`@targus/core`: what targus tells Slack, webhooks and pull requests.

- `NotificationEvent` is the message a webhook gets; `slackMessage` and `pullRequestComment` write it for
  Slack and GitHub, and `buildNews` decides whether a changed build is news at all.
- Contracts of a project's webhooks: `GetNotificationsResponse`, `GetCommentAccessResponse`,
  `CreateWebhookRequest`, `UpdateWebhookRequest` and their answers. `webhookUrlProblem` says why an
  address is refused.
- `GitHubClient` has `commentAccess` and `putPullRequestComment`: an implementation of it needs both.
- `platformLabel` and `pullRequestUrl` are exported.
