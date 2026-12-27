# Project settings

Open a project in the review UI and choose **Settings** in the bar on the left (at the bottom on a
phone). Every member of the GitHub org can read the page. Changing anything needs write access to the
repository on GitHub, or for a personal account, being its owner. Without it the page says so and
shows the settings as they are.

## General

- **Name**: what the project is called in targus. The repository does not change.
- **Default branch**: the branch that pull requests are merged into. The [library](review.md#the-library)
  shows the stories of its newest accepted build. targus does not look the name up on GitHub, so
  after a typing mistake the library is empty.
- **Allowed differing pixels**: a story needs review when more of its pixels than this differ from
  its baseline. Leave it empty for the server's default, which is 20 unless whoever runs the server
  changed it. `0` lets nothing differ. A few pixels absorb rendering noise, but a high number also
  hides real changes: on a phone screenshot a dot 8 points wide is already over 400 pixels. If a story
  differs from run to run, [make it render the same every time](prepare-your-app.md) before you raise
  the number.

A new number of pixels counts from the next build. A run that is in progress while you change it
stops with [an error](troubleshooting.md#results-the-server-refuses) that asks you to run it again.

## Tokens

CI publishes builds with a project token, in the secret `TARGUS_TOKEN`. A project can have several.
Give each place that publishes its own, named after it, so that you can revoke one without stopping
the others.

- **Create token** shows the token once. Copy it into the secret before you leave the page; nobody
  can read it again, only make another.
- The list shows the last four characters of each token, who made it, and when it was last used, to
  about an hour.
- **Revoke** stops a token at once and for good. CI jobs that use it fail with
  [exit code 3](troubleshooting.md#the-token-is-rejected-exit-3).

Under the list are the two lines that point the CLI at the server from
[your own machine](quickstart.md#3-send-the-first-build).

To replace a token without a gap, create the new one, put it in the secret, wait for a build to use
it, then revoke the old one.

## Notifications

Slack channels, webhooks and the comment on pull requests have [a page of their own](notifications.md).

## Delete project

Deleting needs the repository's name typed out. The project's builds, baselines, library and tokens
disappear from targus for everyone, and it cannot be undone. The repository on GitHub is not touched,
and can have a new project, which starts without baselines.

If GitHub requires the targus check before a pull request is merged, remove that rule from the
branch's protection as well: no build will report the check any more.
