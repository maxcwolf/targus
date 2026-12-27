# 0069. Several devices share one run and one port

## Status

accepted

## Date

2026-12-26

## Context

A run captured one simulator, which the user created, looked up and passed with `--udid`. A team that
wants its stories on an iPhone and an iPad needed two jobs, two UDIDs and two targets.

Every app of a user connects to the same port, 7007, which is compiled into it. So with two simulators
on, whichever app connects first is taken for the one being captured, and the picture can be of the
wrong screen. That could happen with one device too, when an app was left running elsewhere.

What was measured on a busy Mac with 16 cores, with a demo app on iOS 26.0:

- `lsof` names the process at the other end of a connection, and `ps` its path, which has the UDID of
  the simulator in it. Eleven of eleven connections were matched, in 150 to 520 ms each.
- The same stories on one simulator and shared by two gave the same images, apart from animated ones.
- Two used simulators captured 96 stories 1.8, 1.9 and 1.8 times as fast as one (111, 117 and 169 s
  against 196, 227 and 312 s) with no story changed. The whole command, with the start of both, took
  119 s for 90 stories where one took 188 s. That was measured once, on a day with less load.
- Two **new** ones took 106 s for 40 stories where one took 76 s, and a story up to 18 s: a new
  simulator is busy setting itself up for minutes.
- The images of GitHub's macOS runners hold three iOS versions at once, and change them. Another
  version draws text a little differently in every story.
- The status bar of an iPad shows the date, so every one of its images would change every day.

## Decision

**Simulators of our own.** A device is the name of a simulator type. The CLI finds or creates
`targus <type> (<iOS version>)` for it, and shuts it down again if the run started it. It never
uses one of the user's by itself, and never deletes any. One it shuts down is not put back as it was
first (ADR 0062): a cancelled CI job may not leave the time, and the next run sets everything again. `--udid` still names one the user looks after.

**A device is a target.** `platforms.ios.devices` lists them. Each but one has a `target`, written by
the user, and so a build, baselines and a check of its own. A target made up from the order or the
name would lose its baselines when somebody reorders the list or moves to a newer phone.

**The iOS version follows the baseline**: the `runtime` of the config, else the one the baseline
build was captured on, else the newest. `POST /api/builds/baseline` answers it.

**One port, routed by owner.** A `ChannelHub` holds each new connection, asks macOS which simulator
its process belongs to, and gives it to that simulator's channel with nothing lost. An app on another
simulator is turned away, and so is a program of the Mac itself, such as a browser with Storybook open,
unless `--host` says that the app may come through one. When the owner cannot be told, the connection
is taken only if exactly one simulator is being captured.

**One simulator at a time, unless asked.** `--simulators <n>` runs several devices at once, and shares
the stories of one device over several simulators, one for every 40 stories, a component at a time.
All of them start, one after the other, before any captures, and new ones are waited for until they
answer promptly.

**Each device fails alone.** The others are published. As the failed one has no build, its status is set
to `failure` through `POST /api/builds/skip` with the `outcome` `failed`, so that a required check does
not wait for ever. A story that ends the app fails alone (ADR 0065). An app that does not start again
ends the capture of its device on all its simulators (ADR 0021); an extra simulator whose app has gone
before the stories are shared is left out instead.

**A directory for each device.** With several, `targus capture` and `--out` write `<out>/ios` and
`<out>/ios-<target>`, and `--from-capture <out>` publishes them all. The manifest of an earlier capture
is removed first, so that what a failed device left behind is not published for another commit. So are those
of every other `<platform>` and `<platform>-<target>` directory of the platforms that are captured: they are of
a device that is no longer in the config. A capture of another platform stays, since iOS and the web are often
captured into one directory by two commands.

## Consequences

### Positive

- One device needs no UDID and no step that creates a simulator, locally and in CI.
- An app on another simulator can no longer be photographed by mistake.
- A new CI image does not change every story.

### Negative

- The simulators we create take 1 to 2 GB of disk each, until the user deletes them.
- Routing depends on `lsof` and `ps`, and on where CoreSimulator puts an app.
- The pull request that adds a device shows all of its stories as new.
- More simulators on a small Mac, or new ones, can be slower than one. We warn, and do as told.

## Alternatives considered

- **A port for each device.** Every existing app would have to read its port from a launch argument.
- **The app says which simulator it is on.** Needs a new version of the app's package first.
- **One build with a variant for each device.** One lost device would hold back all of them.
- **A CI job for each device.** Still works, with `--device <target>`, at the price of more runners.
- **As many simulators at once as the Mac has room for.** New ones, which are the rule in CI, made it
  slower and unstable.
