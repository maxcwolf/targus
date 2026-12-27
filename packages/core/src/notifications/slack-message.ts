import { platformLabel, pullRequestUrl } from '../platform.ts';
import {
  webhookEventLabels,
  type EventBuild,
  type EventStory,
  type NotificationEvent,
} from './event.ts';

// The Slack message of an event, in Slack's own markup (mrkdwn).

/** How much of a comment or a reason a message quotes. */
const maxQuoteLength = 300;

type EventOf<Type extends NotificationEvent['type']> = Extract<NotificationEvent, { type: Type }>;
type BuildEvent = Exclude<NotificationEvent, { type: 'webhook.test' }>;

/**
 * Text from a branch, a story or a person, as text. Without this `<!channel>` in a comment would
 * wake up everybody, and `<https://…|build>` would be a link targus did not write.
 */
function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** A name, which must not start a line of its own. */
const nameText = (text: string): string => escaped(text.replace(/\s+/g, ' '));

function link(url: string, text: string): string {
  return `<${escaped(url).replaceAll('|', '%7C')}|${text}>`;
}

function quoted(text: string): string {
  // By characters: half of an emoji is not text, and Slack could refuse the whole message.
  const characters = Array.from(text);
  if (characters.length <= maxQuoteLength) return escaped(text);
  return escaped(`${characters.slice(0, maxQuoteLength).join('')}…`);
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** `Header`, for the component `Components/Header`. */
const componentOf = ({ title }: EventStory): string => title.split('/').at(-1) ?? title;

/** `Header / Long title`. */
function storyText(story: EventStory): string {
  const component = componentOf(story);
  return nameText(story.name === null ? component : `${component} / ${story.name}`);
}

/** The names, and how many of the `total` they leave out. */
function listed(names: readonly string[], total: number, more: (rest: number) => string): string {
  const rest = total - names.length;
  return rest > 0 ? `${names.join(', ')} and ${more(rest)}` : names.join(', ');
}

const storiesLine = ({ stories, storyCount }: BuildEvent['data']): string =>
  listed(stories.map(storyText), storyCount, (rest) => `${rest} more`);

/** `*Changes approved by anna* in storefront`, the first words linking to `url`. */
const inProject = ({ project, build }: BuildEvent['data'], text: string, url = build.url): string =>
  `*${link(url, text)}* in ${nameText(project.name)}`;

/** `*12 changes need review* in storefront · iOS dark`. */
function headline(data: BuildEvent['data'], text: string, url?: string): string {
  const { platform, target } = data.build;
  const where = [platformLabel(platform), nameText(target)].filter((part) => part !== '');
  return `${inProject(data, text, url)} · ${where.join(' ')}`;
}

/** Which build it is, and `last`. */
function buildLine({ project, build }: BuildEvent['data'], ...last: readonly string[]): string {
  const { branch, number, prNumber } = build;
  return [
    nameText(branch),
    ...(prNumber === null ? [] : [link(pullRequestUrl(project.repo, prNumber), `#${prNumber}`)]),
    `build ${number}`,
    ...last,
  ].join(' · ');
}

function countsText({ counts }: EventBuild): string {
  const states = ['changed', 'new', 'removed'] as const;
  return states
    .filter((state) => counts[state] > 0)
    .map((state) => `${counts[state]} ${state}`)
    .join(', ');
}

function needsReviewText({ data }: EventOf<'build.needs_review'>): string {
  const { build, stories, componentCount, storyCount } = data;
  const names = stories.map((story) => nameText(componentOf(story)));
  const what = build.hasBaseline
    ? plural(storyCount, 'change needs', 'changes need')
    : `No baseline yet: ${plural(storyCount, 'new snapshot needs', 'new snapshots need')}`;
  return [
    headline(data, `${what} review`),
    buildLine(data, countsText(build)),
    listed(names, componentCount, (rest) => plural(rest, 'more component', 'more components')),
  ].join('\n');
}

function failedText({ data }: EventOf<'build.failed'>): string {
  const { build, outcome, storyCount } = data;
  const line = buildLine(data, ...(build.ciUrl === null ? [] : [link(build.ciUrl, 'CI run')]));
  if (outcome === 'unfinished') return [headline(data, 'The run did not finish'), line].join('\n');
  const what = `${plural(storyCount, 'snapshot', 'snapshots')} failed to render`;
  return [headline(data, what), line, storiesLine(data)].join('\n');
}

function reviewedText({ data }: EventOf<'build.reviewed'>): string {
  const { outcome, reason, storyCount } = data;
  const by = nameText(data.by);
  if (outcome === 'approved') {
    // Sent when nothing of the commit waits any more, so it is not about one platform.
    return [inProject(data, `Changes approved by ${by}`), buildLine(data)].join('\n');
  }
  const what = storyCount === 1 ? 'a change' : `${storyCount} changes`;
  const why = reason === null ? '' : `: "${quoted(reason)}"`;
  return [headline(data, `${by} denied ${what}`), buildLine(data), storiesLine(data) + why].join(
    '\n',
  );
}

function commentText({ data }: EventOf<'comment.added'>): string {
  const { comment } = data;
  const what = `${nameText(comment.author)} commented on ${storiesLine(data)}`;
  const quote = quoted(comment.body).replaceAll('\n', '\n> ');
  return `${headline(data, what, comment.url)}\n> ${quote}`;
}

function testText({ data }: EventOf<'webhook.test'>): string {
  const events = data.events.map((event) => webhookEventLabels[event].toLowerCase()).join(', ');
  return `*targus is connected to ${nameText(data.project.name)}.* This channel hears about: ${events}.`;
}

function textOf(event: NotificationEvent): string {
  switch (event.type) {
    case 'build.needs_review':
      return needsReviewText(event);
    case 'build.failed':
      return failedText(event);
    case 'build.reviewed':
      return reviewedText(event);
    case 'comment.added':
      return commentText(event);
    case 'webhook.test':
      return testText(event);
  }
}

/** The body for a Slack incoming webhook. */
export function slackMessage(event: NotificationEvent): {
  readonly text: string;
  readonly unfurl_links: false;
} {
  return { text: textOf(event), unfurl_links: false };
}
