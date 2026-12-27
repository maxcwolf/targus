# 0067. What Storybook knows of a story comes with its capture

## Status

accepted

## Date

2026-12-26

## Context

A reviewer who sees that a story changed asks what the story is: which component, with which props,
written where. The answer is in Storybook, but the review UI has only the pictures. A published web
Storybook (ADR 0052) can show it, one frame and one click away, and an app that has only an on-device
Storybook has nothing to publish.

## Decision

**It is read while the story is on screen.** Storybook sends `storyPrepared` to the CLI for each story
a device shows: `argTypes`, `initialArgs` and `parameters`. On the web the same is in the story store
of the page, which the CLI reads after the capture. No source file is parsed, so what is shown is what
Storybook itself shows, and a project configures nothing.

**One function reads both.** Storybook's channel writes what JSON lacks, such as a function or a date,
as marked strings (telejson). The web side writes the same marks, and `describeStory` in core turns
either into a `BuildStories` document. Values are cut to one line of text by the CLI: the server and the
review UI never handle the values themselves.

**It never decides anything.** A story that cannot be described is captured as before. The document
is sent before the results, so it is there when the check says the build is ready; if that fails, the
run warns and goes on. The limit is 1 MB: a larger one goes without the props, then without the args.

**A story that was left out keeps its details.** A run with `--only-changed` or `--filter` takes those
of the stories it did not capture from its baseline build, as their images are.

**A component is what all its stories say of it.** Without docgen, Storybook knows only the props that a
story sets or documents itself, so the props of the stories of one title are put together.

**The link is to the commit.** Storybook names a story's file relative to the folder it was bundled in.
The CLI looks it up in git's list of the files of the build's commit: in the folder it runs in, or else
the only file whose path ends that way. A link leads to the captured code or is not there.

## Consequences

- A device sends no functions: a prop such as `onPress` is in the table when Storybook documents it, but
  not as something the story sets.
- What a device knows of a component's props depends on the Babel or Metro setup of the app. Without
  docgen, only the args and the `argTypes` that the stories write themselves are known.
- In a monorepo, targus can run in any folder. Only when two files could be meant, and it does not run in
  the one Storybook was bundled in, is there no link.
- Args are stored as text and shown to everyone who can open the project. The stack of an `Error` is left
  out, since it names files of the machine.
- What a `Map` or a `Set` holds is not known, since Storybook's channel does not send it.
- The review UI makes one more request per build, which the browser keeps.

## Alternatives considered

- **Read the source with a docgen of our own.** It would work without a running Storybook, but would
  disagree with Storybook wherever a project configures it.
- **Send the details with each result.** The component's props would be repeated for each of its stories,
  and results have a size limit that large Storybooks already come near.
