# 0064. The bundler says what changed

## Status

accepted

## Date

2026-12-26

## Context

A pull request that edits one component captured every story, on a simulator at a second or more
each. Leaving out the stories the change cannot affect is safe only if "cannot" is known.

The usual way is to ask git which files changed and to follow imports from them. It needs the
baseline's commit in the clone, which shallow clones, squashes and rebases lose. It needs a list of
files that count for every story: the lockfile, the Babel and Metro config, the environment. Such a
list is never complete, and each gap is a change nobody sees. On a pull request, CI often builds a
merge commit that is neither side of the diff.

## Decision

**Compare what was bundled.** The bundler writes a module list into its own output: each module's
path, a hash of its compiled code, and what it imports. Metro does so through `withTargusMetro`
(`@targus/react-native/metro`), Vite through the Storybook addon `@targus/cli`. Every `targus run`
uploads its list with the build (`PUT /api/builds/:id/modules`). A later run asks which build is its
baseline (`POST /api/builds/baseline`), compares the two lists (`compareModules` in core), and leaves
out the stories whose file reaches no module that differs.

**When in doubt, capture.** Everything is captured when a module that every story loads differs, when
there is no list on one side, or when one of the `parts` differs: named facts that no module shows,
such as each file of the native app, a static file, a Vite `define`, the browser, the simulator or the
CLI's version. The simulator is compared by its type, since anybody can give it a name, and the CLI by
a hash of its code too, since one from a checkout changes without a new version. Values from the environment are stored as hashes. A module that nothing imports counts
for every story. The run prints the one reason.

**The files are compared as well.** A plugin can change a file after its modules are compiled, as one
that fills in a stylesheet at the end does. No module shows it. So the list has each file of the bundle
with a hash of what went into it, a hash of what is on disk, and its modules. A file into which the same
went and of which something else came out counts for the stories that load it. The names of the other
files, which hold hashes, are taken out first. A file no module refers to is a `static:` part.

**The same code is not enough.** A story is left out only if the baseline shows what its code draws:
it was unchanged there, or its change was approved, or it was itself left out for this reason
(`carriesOver`). A story that was denied, failed, was unstable or still waits is captured again,
though its build is a baseline (ADR 0056). The server checks this when it stores the results, and
answers `conflict` when a review changed it during the run.

**The baseline is pinned.** The CLI sends the baseline it planned with as `baselineBuildId`, and the
server uses it if it is one the build may have. Otherwise a build of the default branch that finishes
during the run would be compared with images nobody planned for.

**Such a build is whole.** A story with the reason `unaffected` is known to look as it did, so unlike
`filter` it does not make the build partial (ADR 0056).

**It is asked for, and not on the default branch.** `--only-changed` or `onlyChanged` turns it on. The
default branch still captures everything, which finds what a module list cannot see, unless the value
is `always`.

**Native apps are compared without what a build adds.** The linker writes the time of each object file
into a program and derives its id from that. Programs are hashed in a temporary copy without the
signature, the debug entries and the id. Two clean builds of the demo app are then the same, file by
file.

## Consequences

- An app that bundles itself with Storybook gets little from this until its entry loads only one of
  the two. The guide shows how, and the run names the import path that is in the way.
- `parameters.targus.skip` is known only once a story is rendered, and a story that has always been
  skipped has no snapshot. So the list names the skipped stories (`skippedStories`), and a run with
  nothing to capture need not start the simulator to ask them.
- A change made to a finished file is not told apart from a changed module in the same file. Metro writes
  one file, so there it is found only when no module changed. Such a change is rare, and the default
  branch captures everything.
- A pull request that only deletes a story file still starts the simulator, to ask which stories are left.
- Fonts installed on the machine are not a part; the operating system's version is.
- One story that is unstable in the baseline is enough to start the simulator in every run.
- A module list is stored once per build, about 50 KB. Retention has to keep it as long as the
  build. If it is gone, the next run captures everything.
- A new setting that changes how stories are captured has to become a part (`withCaptureFacts`), or
  changing it leaves old images in place.
- Storybooks built with webpack, and Android apps, have no list yet and are captured whole.
