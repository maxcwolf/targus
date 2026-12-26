// Where targus may send a webhook. The server calls the address on behalf of whoever typed it, so an
// address inside somebody's network, or one that is not encrypted, is refused before anything is
// sent. A public name that resolves to a private address is the host's to refuse
// (docs/hosting-portability.md).

const slackHost = 'hooks.slack.com';
const slackExample = `https://${slackHost}/services/`;

/** Names that only mean something inside one network. */
const localSuffixes = ['.localhost', '.local', '.internal', '.home.arpa'];

/** An address of a machine by number. `URL` has already turned `0x7f.1` into `127.0.0.1`. */
const ipv4 = /^\d+\.\d+\.\d+\.\d+$/;

/** The host as `URL` spells it, without the dot that may end a full name. */
const hostOf = (url: URL): string => url.hostname.replace(/\.$/, '');

function parse(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

const isPrivateName = (host: string): boolean =>
  !host.includes('.') || localSuffixes.some((suffix) => host.endsWith(suffix));

/** Why no webhook may go to an address, by what is wrong with it; the first that applies is said. */
const addressProblems: readonly (readonly [
  isWrong: (url: URL, publicUrl: string) => boolean,
  text: string,
])[] = [
  [({ protocol }) => protocol !== 'https:', 'The address must start with https://.'],
  [
    ({ username, password }) => username !== '' || password !== '',
    'The address must not contain a user name or password.',
  ],
  [({ port }) => port !== '', 'The address must use the standard port, 443.'],
  [
    (url) => ipv4.test(hostOf(url)) || url.hostname.startsWith('['),
    'The address must have a name, not an IP address.',
  ],
  [(url) => isPrivateName(hostOf(url)), 'The address must be reachable from the internet.'],
  [
    (url, publicUrl) => hostOf(url) === parse(publicUrl)?.hostname,
    'The address must not be targus itself.',
  ],
];

function slackProblem(url: URL): string | null {
  const [, first, ...rest] = url.pathname.split('/');
  if (url.hostname === slackHost && (first === 'triggers' || first === 'workflows')) {
    return (
      'That is a Slack workflow link. targus needs an incoming webhook, which starts with ' +
      `${slackExample}.`
    );
  }
  const isIncomingWebhook =
    url.hostname === slackHost &&
    first === 'services' &&
    rest.length === 3 &&
    rest.every((part) => part !== '') &&
    url.search === '';
  return isIncomingWebhook ? null : `A Slack webhook starts with ${slackExample}.`;
}

/**
 * Why targus does not send the messages of a webhook of `kind` to `text`, in a sentence to show, or
 * null when it does. `publicUrl` is the server's own address.
 */
export function webhookUrlProblem(
  kind: 'slack' | 'generic',
  text: string,
  publicUrl: string,
): string | null {
  const url = parse(text);
  if (url === null) return 'This is not a web address.';
  const [, problem] = addressProblems.find(([isWrong]) => isWrong(url, publicUrl)) ?? [];
  return problem ?? (kind === 'slack' ? slackProblem(url) : null);
}

/** How much of an address behind its host is shown, and how much has to stay hidden for that. */
const shownEnd = 4;
const hiddenAtLeast = 8;

/** Enough of a webhook's address to tell one from another, and too little to use it. */
export function maskWebhookUrl(kind: 'slack' | 'generic', text: string): string {
  const url = parse(text);
  if (url === null) return '';
  if (kind === 'slack') return `${url.hostname}/services/…${text.slice(-shownEnd)}`;
  const rest = `${url.pathname}${url.search}`;
  if (rest === '/') return url.hostname;
  const end = rest.length >= shownEnd + hiddenAtLeast ? rest.slice(-shownEnd) : '';
  return `${url.hostname}/…${end}`;
}
