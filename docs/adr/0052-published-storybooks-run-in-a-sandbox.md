# 0052. Published Storybooks run in a sandbox, behind a signed link

## Status

accepted

## Date

2026-12-26

## Context

A team can publish the static Storybook of a commit, and reviewers open it in the review UI, with
live controls, beside the captures of the device (the `publishedStorybook` feature). A Storybook is
a web app somebody else wrote: whoever holds a project token can run any script in the browser of
whoever opens it. It is served from the review UI's own host, because `workers.dev` gives us no
second domain to keep it on.

So the script must not be able to use the reviewer's session, read the review UI, or reach another
tenant's files. Two facts shape the answer. A page in a sandbox without `allow-same-origin` has an
origin of its own (`Origin: null`), and its requests carry no cookies, so the session cannot
authorize the files it loads. And what is uploaded has to be stored and served without trusting its
names or types.

## Decision

**Every file is sandboxed by its response.** `GET /api/storybook-files/:token/*` answers every file
with `Content-Security-Policy: sandbox allow-scripts allow-forms allow-modals`, whatever loads it;
the review UI's iframe sets the `sandbox` attribute too. We
never add `allow-same-origin` while the files are on the review UI's host. The other headers are
fixed as well (`apps/api/src/routes/storybook-response.ts`): `nosniff`, `no-referrer`,
`Cross-Origin-Resource-Policy: cross-origin`, a private cache of four hours, and
`Access-Control-Allow-Origin: *`, which is on this route only and is needed because the page's own
scripts and fonts are cross-origin to it. There is no `frame-ancestors`: Storybook's manager frames
its own preview, and the origin of that frame's ancestor is opaque.

**Only a frame gets a file.** The sandbox does not cover two things that follow from the host we
share. A sandboxed page that is a tab's own page can still call `history.replaceState` with any path
of its host, and so look like targus at a targus address. And the review UI's `script-src 'self'`
(ADR 0053) allows a published file as a script of the review UI itself, should an HTML injection
ever ask for one. So the route reads what the browser says a request is for. `Sec-Fetch-Dest:
document`, a tab, is redirected to the review UI's page of that Storybook, which asks for a sign-in;
the whole Storybook, manager included, is shown at `/projects/:id/storybook`, a page of ours with a
bar that says what it is and the Storybook in an iframe below it. No link of the review UI leads to a
file. A `Sec-Fetch-Site: same-origin`
request, which only the review UI's page makes since every request from the sandbox is `cross-site`,
gets a file for an iframe or a `fetch`, and else 404. The answers vary by both headers, so that a
file cached for the frame is not used for a tab. A browser that sends neither still has the sandbox.

**The link is the permission.** The token in the path is `<storybook id>.<expiry>.<signature>`, the
signature being the HMAC-SHA256 of `storybook-files:v1:<id>.<expiry>` under `SESSION_SECRET`. The
text before the id keeps it apart from anything else that secret signs. `GET
/api/projects/:id/storybook` gives a link out only to a member of the project's org, with
`Cache-Control: no-store`; the CLI gets the address of a page that asks for a sign-in instead,
since what it prints ends up in CI logs. An expiry is a multiple of four hours, four to eight hours
ahead, so that the links made within four hours are the same and the browser can cache the files.

**The manifest decides what a path means.** Publishing sends the list of files (path, SHA-256,
size), which is stored with the Storybook. A requested path is only compared with that list, and
the object is found by the hash the list has for it. The type comes from the path's extension and a
fixed table, else `application/octet-stream`; the type a file was uploaded with is not kept.

**Publishing never decides a check.** `targus publish` is a command of its own, since the web build
is often made in another job than the captures; the two meet at the commit. `targus run` can publish
as well, after its builds, and then a Storybook that cannot be published is a warning: the check is
about the captures.

**Files belong to a project.** They are stored under `files/<project id>/<hash>` and recorded in
`project_files`. Unlike images (ADR 0014) they are not shared: one more copy of Storybook's own
files per project is cheap, and no project can learn what another has, or publish a file it has not
sent. The bytes are checked against the hash, stored, and then recorded, and a Storybook becomes
visible when `POST /api/storybooks/:id/complete` finds every file recorded. Publishing the same
files for the same commit and branch again is the same Storybook, so a retry needs no idempotency
key. The branch counts because a new branch starts at a commit another one may have published, and
must not take that branch's Storybook away (this changes the key ADR 0050 gave `storybooks`).

**Pages get a storage that does not throw.** `localStorage` throws in the sandbox, and much code
(React Native's AsyncStorage on the web) reads it unasked. Each `.html` response has a small script
first in its head that puts one in memory, only where the browser's own throws.

**What the preview says is not trusted.** The review UI steers the preview in its iframe, and reads
the story's args from it, over Storybook's own `postMessage` channel. It takes a message only from
the window of that iframe and with the origin `"null"`, up to 1 MB, for the few events it knows and
in the shape it expects (`apps/web/src/features/storybook/channel.ts`). Names and values are shown
as text, marks for functions are never evaluated, and no message can change the address or call the
API. What the UI sends has no origin to be addressed to (`"*"`), so it holds only story ids and the
values typed into the controls. An iframe that loads a second page is no longer the preview: the
review UI stops listening to it and offers to load the story again. Titles and values can also be made
to be too deep to walk, so the tree of stories ends at a fixed depth and such a value is not written
out.

**A link is renewed before it expires.** It is asked for again every hour. The live story uses a new
one from the next story on, or when it is reloaded, so that the story on screen is not lost. The
whole Storybook changes to it, and so starts again, only once the one it has may expire within two
hours.

**The address names the Storybook.** `?branch=` and `?sha=` in the address of a page are what is asked
for: the commit, else the newest of the branch. Only an address with neither gets the Storybook that
belongs to the captures, that of their build's commit. In the library `?branch=` names the captures as
well: what the newest build of that branch captured, or, for the default branch, what is accepted
there. `?build=` names the captures of one build, or with `?basis=accepted` what is accepted as of it, and leaves `?branch=` and `?sha=` to the Storybook.

The details of a build's stories (`PUT` and `GET /api/builds/:id/stories`) are kept as files of the
project too, with the hash on the build. They are plain JSON behind the usual authorization, not
part of the sandbox or the flag.

## Consequences

### Positive

- A script in a Storybook cannot read cookies, call the API as the reviewer, touch the page around
  it, navigate it, open windows or register a service worker. We checked each of these in Chromium
  with a page made to try them, in the iframe and in a tab. It cannot put a targus address over a
  page of its own either. Writes with `Origin: null` were already
  refused (ADR 0015).
- An unmodified Storybook works, its manager included.
- A link shows one Storybook of one project, and the files of a deleted project are not served.

### Negative

- Anyone given a link, and anyone removed from the org after getting one, can view that Storybook
  until it expires, at most eight hours later, and their own browser may keep its files up to four
  hours more. Changing `SESSION_SECRET` ends every link, and every session.
- The token is in the URL. Our own log lines hold the route's pattern, not the path (ADR 0020), but
  Cloudflare's request logs may hold the URL.
- IndexedDB, cookies and service workers (MSW) do not work inside a published Storybook. That needs a
  separate domain with a host per Storybook.
- A browser that sends no `Sec-Fetch` headers (Safari before 16.4, or any over plain http) still opens a file in a tab, on
  our host, where it can be made to look like targus. Nothing targus asks for is typed into a page,
  since sign-in is at GitHub.
- A file cannot be opened or shared by its own address; the address to share is the review UI's page.
- The sizes, and so the total, are what the publisher says. Each upload is limited on its own, and a
  project token can upload any number of files anyway.
- Each file is a Worker request and a database read, 28 to 42 for a first visit to a story.
- Nothing deletes old Storybooks yet, so the feature stays off by default.
- Safari and Firefox are not checked yet.

## Alternatives considered

- **`allow-same-origin` with a strict `script-src`.** Storybook builds have inline scripts and eval,
  and one mistake would give the script the reviewer's session.
- **Authorizing files by the session cookie.** The sandbox sends none. Making it `SameSite=None`
  would weaken it for every other route and still not reach an opaque origin's module scripts.
- **A table of issued links.** They could be revoked one by one, at a write per visit.
- **Signed links straight to the bucket.** No Worker request per file, but the headers that make the
  sandbox would be the bucket's, and R2's binding signs nothing.
- **A separate domain.** The strongest isolation, and what lifting the limits above needs. It is a
  domain to buy and a wildcard route to run; the links and the storage would stay as they are.
