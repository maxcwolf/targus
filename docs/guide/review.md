# Review changes

When a pull request changes how a story looks, its `targus/ios` check says how many changes
await review. Clicking the check on the pull request opens the build in the targus review UI. Each platform
reports its own check, named after it (`targus/ios`, and `targus/web` or `targus/android` once
those are captured), and has its own baselines; branch protection requires each one separately. So
does each target of a platform, whose check has the target after the platform: `targus/ios (ipad)`. You
name a target with a second [device](several-devices.md#name-the-devices). Dark mode and larger text are
in the same build as the rest, as [snapshots of their own](dark-mode-and-text-sizes.md), unless a whole run
is dark: that has the target `dark`.

## Who can review

Sign in with GitHub. You can review a project's builds when you are a member of the GitHub
organization that owns the repository. For a repository on a personal account, its owner
reviews.

The menu under your name in the top right has the **Theme** (light, dark, or the one your system
uses, which is the default), the keyboard shortcuts and **Sign out**. The theme is kept in this
browser. Captures are shown on the same neutral background in both. The list of keyboard shortcuts
has a switch, **Single-key shortcuts**, that turns off those that are a letter, digit or sign alone.
Turn it off if you speak to your computer. The arrows and `Esc` keep working.

## The build page

The counters across the top are also filters: **Snapshots**, **Changes**, **Approved**, **Denied**
and **Unreviewed**, with **New**, **Removed** and **Changed** under **More**. When a build has them,
**Errors**, **Unstable**, **Skipped** and **Quarantined** are there too, and so is **Unresolved**: the
stories with an unresolved [comment](#comments). A snapshot is one capture: a story with a dark variant
has two. **Changes** are the changed and the new ones; removed snapshots are counted apart. The page
opens on what needs somebody: **Errors** when a story failed to render, then **Unreviewed**, then
**Denied**. The line under the build's number links to the errors and the denied changes, which keep the
check red. **Find stories** narrows any filter to the stories with those words in their component, name, id or
variant. The filter and the search are part of the address, so a copied link shows the same stories.

The header shows the platform and device, the PR, the commit with its CI job, and the baseline
build the build was compared with; on a phone, tap the PR and the commit to unfold them. A line above it says when a newer build of the branch is the one
to review, when there was nothing to compare with (in a project's first build, or on a pull
request whose starting point has no build yet), and when the build was compared with an earlier one
of the same pull request. Below it are links to what the same commit has on other
[devices](several-devices.md) and platforms, with how much each has left to review; once a build is
reviewed, the end of the review links to the next one that waits. While a run is still capturing, the page refreshes
by itself. When a build lost most of its snapshots, a notice says how many are missing: if the run
stopped early, run it again instead of approving that.

Each row has a small picture of the story. The variants of one story, such as **Dark** or **Text
size AX5**, are listed under its name. **Cut** on a row means that the picture stops before the story
does; the story's page says why. Opening a story and coming back, with `Esc` or the arrow,
returns to its row.

**Approve all** approves every change still pending in the build, whatever the filter shows. It asks
first, and says how many changes it approves and how many missing snapshots it takes out of the
baseline. If someone else decides one of them while it runs, their decision stands and the result
says how many were left that way. The changes of [quarantined](#flaky-stories) stories are left out.

You can also decide from the table without opening a snapshot. Each changed or new story has a
**Deny** and an **Approve** button on its row; the one it already has is shown pressed, and the
other changes the decision. A component's row has **Deny N** and **Approve N**, which decide
every story under it that is still unreviewed and leave the ones already decided alone. That
includes what somebody else decided since you opened the page: the table then says how many were left. So do the
same buttons on a story with several variants. A removed story has the buttons too when the build
lost most of its stories ([rule 7](#how-baselines-and-approvals-work)). A decision that could not be saved is listed at
the top of the page and on its row until it goes through.

A row with [comments](#comments) shows how many, and how many of them are unresolved. The count opens them.

## The snapshot viewer

Open a story to compare it with its baseline. The title names the variant when it is not the default
one, and **Variants** links the story's other captures in the build (dark, larger text).

- **1 up**: one image at a time. `s` switches between the new image and the baseline; on a touch
  screen, tap the image, or swipe to either side. `1` switches too when you are in 1 up already.
  Each story opens on its new image.
- **2 up**: baseline and new side by side. They zoom and scroll as one.
- **Slider**: drag across the image to wipe from one to the other. The diff is marked on the new side only.
- **Diff**: marks the changed pixels on top of the new image, in every mode. It is on when a review
  opens; `3` turns it off, and on again, for the stories that follow too. In 1 up, turning it on
  shows the new image. While it is on, choose how: **Highlight** tints them, **Focus** dims
  everything else and leaves them as captured, **Strobe** blinks the tint so a small change is easy
  to find. The opacity slider sets how strong the mark is.
- **Go to change** (the target icon): zooms to the first area that changed, and to the next one each
  time after that.
- **Zoom**: `+` and `-`, up to 800%. A pinch, or the wheel with Ctrl or Cmd held, zooms around the
  pointer. Drag, or scroll, to move a zoomed image. **Fit** shows the whole image again, and every
  story opens that way.
- **100%** is the size the images had on the device: each is divided by the pixel ratio it was
  captured at, so a 3x iOS capture is shown at a third of its pixel width and height.

A story taller than the screen has one tall image ([Long screens](prepare-your-app.md#long-screens)).
It opens fitted to the width, at its first change if that is further down, with a ring around it;
scroll through it, or go from change to change. A note above
the images says when a part of the story is not in them, and what to do about it. It never affects
the review or the check.

Baseline and new are always shown at one scale, aligned top left. When their sizes differ, the
viewer says so above the images, and the area the smaller one does not cover is hatched with wide
stripes. Areas the diff ignores are hatched with thin lines, on both images.

Under the images, **Baseline** links the build this one was compared with and says how many pixels
differ. For a story that failed to render, the viewer shows what it threw, with a **Copy** button.

| Key       | Action                                   |
| --------- | ---------------------------------------- |
| `j` / `→` | next snapshot                            |
| `k` / `←` | previous snapshot                        |
| `a`       | approve                                  |
| `d`       | deny                                     |
| `u`       | undo                                     |
| `m`       | open the comments and write one          |
| `1`       | 1 up; again, the other image             |
| `2`       | 2 up                                     |
| `3`       | turn the diff off, or on again           |
| `s`       | in 1 up, switch between new and baseline |
| `c`       | zoom to the change, then to the next one |
| `+` / `-` | zoom in and out                          |
| `0`       | fit the image to the pane                |
| `Esc`     | close the comments, or else back to the build, at this story's row |
| `?`       | list every shortcut, on any page         |

In the **Unreviewed** filter, a decision moves straight on to the next snapshot that is still
pending, so `a`, `a`, `d`, `a` walks through a build. The list of stories stays as it was when you
started: a decided story keeps its place, so `k` goes back to it to change the decision, and stories
you skipped come round again at the end. After the last decision the page says how many changes were
approved and denied, and how many snapshots failed to render when that still keeps the check red, with a
link to the build.

**Undo** takes a decision back, so that the story is unreviewed again. It undoes the decision on the
story on screen. When that one has none, because the review has just moved on to it, it undoes your last
decision and goes back to that story.

A decision waits until the images on screen have loaded. If one fails, **Try again** asks for it again.

On a phone the viewer opens in **1 up**, with **Undo**, **Deny** and **Approve** at the bottom of
the screen, and the whole capture above them. Pinch to zoom; **Fit** shows all of it again. How the
diff is drawn is in a menu next to **Diff**. The bar with **Builds** and **Library** comes back when
you go back to the build. There and on a tablet, **Stories** opens the list that a wide screen shows
on the left.

Every decision updates the check at once:

| Build                                    | Check                                                       |
| ---------------------------------------- | ----------------------------------------------------------- |
| the run is still capturing               | pending: "Capturing"                                        |
| no results two hours after it was opened | failure: "The run did not finish"                           |
| the first one on the default branch      | success: "First build: N snapshots are now the baseline"      |
| changes still pending                    | pending: "N changes awaiting review"                        |
| most stories gone, and nothing else to review | pending: "N removed snapshots awaiting review"           |
| a pull request with nothing to compare with | pending: "No baseline yet: N new snapshots awaiting review" |
| every change approved                    | success: "All visual changes approved"                      |
| nothing changed                          | success: "No visual changes"                                |
| none, because of [`targus skip`](../reference/cli.md#targus-skip) | success: "Skipped: nothing to review for this commit" |
| at least one change denied               | failure: "N changes denied"                                 |
| at least one story threw while rendering | failure: "N snapshots failed to render"                       |

A story has one snapshot in each of its variants, such as `dark`, and the check counts those.

Stories that are gone, and quarantined ones that would otherwise hold the check back, do not decide
it. They are counted at the end of its text: "No visual changes, 2 removed".
A run with `--filter` or `--limit` looked at some of the stories only, so its check ends in "partial
build". A story it left out that still waited in the last build of that pull request or branch goes on
waiting: it is shown in the new build as it was captured before, so leaving out a denied story does not
turn the check green. The stories that [`--only-changed`](only-changed.md) left out are not missing in that sense:
nothing they use has changed. The check says how many: "No visual changes, 75 not affected".

A commit has one check per platform and target. When it was captured more than once, on two devices
for example, the check adds up the newest build of each device, and opens the one that needs somebody
most.

A run that was cancelled or whose machine died sends no results. Run the job again: a new build takes
over the check.

If GitHub cannot be reached, the decision is saved all the same, and the page of the build says that
GitHub does not show its latest state yet. targus sends the check again when somebody opens the build or
reviews a story of it, and once an hour by itself.

Denying is not final. Approve the story later, or push a fix: the next build is compared again.

An approval can be taken back until the default branch has moved on from it. Once a later build of `main`
was compared with the approved image, that image is the baseline, and undoing or denying the approval
is refused, with the number of that build. To go back then, change the code and push it. The same goes for a
pull request that has nothing on `main` to compare with, such as the one that adds targus: once it has a
newer build, which was compared with the approved image, change the code to go back.

### Comments

**Comments** in the bar of the viewer, or `m`, opens what people wrote about the story: beside the
images on a wide screen, under them on a tablet or a phone. The panel stays open as you move to the
next story. `Esc` closes it.

- **Comment** starts a thread, **Reply** answers it. Ctrl or Cmd with Enter sends either. `Esc`
  takes the keyboard back to the viewer's shortcuts, and pressed again closes the comments. You can
  change the text of your own comments.
- **Deny with this reason** denies the story and keeps what you wrote as the reason. `d` and **Deny**
  still deny without one; **Add a reason** in the message that follows, or **Add as the reason** under
  the comments of a denied story, gives it afterwards. Undoing the denial leaves the comment, marked as
  the reason for a denial that was undone.
- **Resolve** closes a thread, and **Open again** undoes that. Everybody who can review the build can
  do both. A resolved thread is folded, not gone. A reply from somebody who had not seen that it was
  resolved opens it again.
- A thread that is not resolved is carried over to the next builds of the pull request, or of the
  branch: it is listed there under the same story and variant, with a link to the build it was written
  on.

A comment shows at once, and what could not be saved comes back into its box with the reason. A text
you have not sent stays in this browser tab until you send it, clear it or sign out. The button of
the comments then says **Draft**, and while you write, or have not sent what you wrote, a decision
does not move on to the next story. Comments are plain text; web addresses in them become links. An
open thread does not hold the check back: deny the story for that. Comments cannot be deleted.

### Flaky stories

Some stories do not look the same twice: a clock, an animation, data that loads late. Best is to make
the story hold still ([prepare your app](prepare-your-app.md)). Until then, **quarantine** it: it is
still captured, compared and shown, but its changes and errors do not hold the check back.

Open a snapshot of the story, and press **Quarantine…** under its images. targus asks for a reason,
which everybody who meets the story sees, with who quarantined it and when. You can change your reason
later with **Edit reason**, for example to add the issue. When the story has other variants in the
build, such as dark or large text, they are quarantined with it unless you untick them.

When a story looks flaky, the page says so. It does when, in the last 50 builds of its platform, the
story was unstable or went back to an earlier look twice or more, or changed on three branches or pull
requests, on each in another way. Nothing is quarantined by itself.

A quarantine is for a story on one platform, on every branch and target. Checks that the story holds
back now are sent again too: at once for the build you are in and up to five others, the newest ones
that no newer build has replaced, and for any other build when somebody opens it. A pull request that
is captured for several targets has a build for each.

In a build, stories that would hold the check back without their quarantine are under **Quarantined**
and not among the changes. The check counts them: "Nothing to review, 1 quarantined". You can still
approve or deny such a change: once approved, it is an approved change like any other, and what the
story is compared with from then on. **Approve all** leaves them alone, so that no flaky image becomes a
baseline by accident.

The project's page has a link to all of its quarantined stories, with the reason of each and the build it
last differed in. On its snapshot's page, a quarantined story says in how many of its recent captures it
differed, and for how many it has not. **Release** it there or in the list once it is fixed: from then on
it decides checks again, in all the variants that were quarantined with it. Whoever can review can do
both.

### About the story

Under the viewer is also what Storybook knows of the story, and the library shows the same under a
story's captures:

- **About**: the descriptions of the component and of the story, whether its play function passed, and
  a link to the story's file on GitHub, at the commit that was captured.
- **Props**: each prop of the component with its type, and what it is in this story: the value the
  story sets, or else the default. A story that sets none has no such column.

There is nothing to set up: `targus run` reads it from Storybook while it captures. When something is
missing:

- **No types, defaults or descriptions of a device's stories**: Storybook gets them from the app's
  bundle, which has them only if its Babel setup writes them. Without that, the table has the props that
  the stories of the component set, and what the story files say themselves in `argTypes` and
  `parameters.docs.description`.
- **No functions**: an on-device Storybook does not send the functions a story sets, such as `onPress`.
- **No link to the file**: the commit does not have the file, or `targus run` ran outside the folder
  that Storybook is built from, such as `apps/mobile`, and the repository has several files that could
  be meant.
- **Nothing at all**: the build was made by an older CLI, or its log has a
  [warning](troubleshooting.md#the-props-of-a-story-are-missing).

The args are stored as text with the build, where everyone who can open the project reads them. Keep real
tokens and customer data out of stories.

### History

Under the viewer, **History** lists every build in which this story was new, changed, removed,
unstable or failed to render, on any branch, newest first, with what the reviewer decided. It is of the
platform and target on screen: what an iPad captured is not in the history of the iPhone. Builds
where it was unchanged are left out. When you push a pull request again and the story looks the same,
its builds share one row, which opens the newest of them and says how many came before it. **Show
older** reads further back. Click a row to open the story in that build. The library
shows the same list under a story's accepted captures.

## The library

**Library** is your Storybook as pictures. It opens on every story as it was last accepted on the
default branch, without opening a build. The list on the left has the folders and components of your story
titles, with one row per story and the number of its variants; the search box also finds a variant,
such as `dark`. With more than one platform, the switch at the top picks whose stories are listed, and
a second one picks the target when a platform is captured more than once, on an iPad for example.

A story's page shows all of its captures side by side: each variant (dark mode, a larger text size,
a mode of your own), then the same story on your other platforms. They are all drawn at one scale,
so a tablet is larger than a phone. A story taller than its screen shows one screen of itself, which
scrolls, and its name says so; **100%** shows all of it at once. Pick a variant to see its history and
to get a link to it.

- **Fit** and **100%** work as in the snapshot viewer. A web capture is only fitted to the width.
- **Frame** draws a device around the screens of a phone or tablet. It is only a drawing: nothing
  but the corners of the capture is covered.
- `j` / `→` and `k` / `←` go to the next and previous story, `Esc` back to all of them, at the one
  you were on.

On a phone or tablet, **Stories** opens the list, and the captures are a strip to swipe through. On a
phone, the zoom and the frame are in a menu beside the views.

### Other branches and builds

The two pickers at the top show the library of something else:

- **Branch** goes to what the newest finished build of that branch captured. A pull request can be
  browsed this way before it is merged. The label says **As captured**: nobody may have accepted it
  yet. Stories that changed, are new, are unstable or failed to render have a badge, and the line under
  the title counts them and leads to them in the build.
- **Build** goes to what one build of the branch captured. It lists the newest 20; the first entry
  leads back to the newest one, or on the default branch to what is **Accepted**.

A line above the captures says what to know about the picture: the change in it is not reviewed yet,
or the story failed to render, with its error, and the picture is an older one. The link in it leads
to the story in that build, which is where it is reviewed.

The address in your browser follows the branch, so it shows something else after the next push.
**Copy permalink** copies a link to what is on the screen now, the story and its view included. Newer
builds do not change it. A link copied from the accepted library shows what is accepted as of that
build, so only a review of that same build changes it.

## How baselines and approvals work

These rules decide what each build is compared with, and when you are asked to review:

1. **The first build on `main` is the baseline.** There is nothing to compare it with, so its stories
   are accepted without a review. A story that failed to render in it is not: it is `new` in the
   build that first renders it.
2. **A pull request is compared with where it started.** Its baseline is the build of the commit
   where the branch left `main` (the merge base), or of the nearest of the 2,000 commits before it
   that has one.
   Changes that landed on `main` after you branched do not show up in your review. When none of those
   commits has a build, it is compared with its own last build that has something accepted, so that
   you see what the new push changed. Without either, every story is `new`.
3. **Each story keeps the last image that somebody accepted.** That is what it is compared with, so
   one story that failed, was denied or still waits for a review does not hold the others back: only
   that story is compared with an older image. A change is accepted when you approve it. An
   `unchanged` story keeps the image it was compared with, not its new capture, so differences too
   small to report cannot add up from build to build.
4. **Each approval is remembered as "this story went from image A to image B".** A later build on
   any branch with the same change for the same story is approved automatically, so re-pushing a
   PR or rebasing it does not ask for the same review twice. The new capture need not be image B to
   the last pixel: it may differ from it by as little as an `unchanged` story may. This also holds
   for builds that finished before you approved: the same change is approved in the later builds that
   show it, on any branch, unless somebody denied it there. When you undo or deny it, those builds ask
   for a review again. Ten builds change at once, first the newest of each pull request and branch; any
   others follow when somebody opens them, or within the hour.
5. **Merging accepts what was approved.** The build on `main` after the merge applies the PR's
   approvals, and later pull requests are compared with it. A change that reaches `main`
   without an approval stays pending there, so it still gets reviewed. This holds for a merge
   commit, a squash merge and a rebase merge alike ([below](#squash-and-rebase-merges)).
6. **A story that errors keeps its old baseline.** It fails the build until a later build renders
   it again. Its other variants, such as `dark`, are then `skipped` and keep theirs.
7. **A removed story needs no review, unless most of them are gone.** The check says how many a build
   lost. When it lost more than 5 and more than half of all stories, a `stories` glob that no longer
   matches is as likely as a clean-up, so the check waits. Approve the removed stories, or
   **Approve all**, if they are meant to be gone. Until then, or when you deny, they stay in the
   baseline, and later builds ask about them again, however few are left.
8. **A skipped story keeps its baseline.** It is not in the build because it asked not to be
   ([`skip`](../reference/story-parameters.md)), so it is not `removed`. When it is captured again it
   is compared with the image it had.
9. **`unstable` never blocks the check, and never becomes the baseline.** A story is `unstable` when
   only the part that keeps moving differs. Nobody reviewed that capture, so the story keeps its
   accepted image, and the next build that captures it stably is compared with that. A difference
   in the part that held still is `changed`, so a regression beside a spinner is reviewed. A story
   without a baseline is `new` first, whether it holds still or not, and that capture is what later
   builds are compared with.

Each platform has its own baselines, and so has each target of a platform. The device has not: after a
switch to another simulator the stories that look different there are `changed`.

The comparison itself is pixel-based: a story is `unchanged` when at most 20 of its pixels differ,
and `changed` otherwise (the 20 is a [project setting](project-settings.md#general)). That is a number of pixels, not a share of the image, so one changed label
on a full phone screen is a change. A capture that is wider, narrower, taller or shorter than its
baseline is always `changed`. Two pixels differ when their colours are further apart than a small
tolerance (0.063, the default Chromatic uses), and differences that are only anti-aliasing are not
counted. A story can set both, with
[`diffThreshold` and `diffIncludeAntiAliasing`](../reference/story-parameters.md#how-a-story-is-compared).
On iOS the home indicator, the bar at the bottom that the system draws over every app, is not
compared.

A story that an older CLI had cut off at the edge of the screen is `changed` once, when it is first
captured whole. Approve it, and it has its full height from then on.

## Squash and rebase merges

A squash merge or a rebase merge puts new commits on `main`, and git no longer connects them to
the pull request's commits. targus does not use that connection. The build of `main` after the
merge is compared with the previous build of `main`, so a story the pull request changed shows as
changed again, from the same image to the same image, and the approval given on the pull request
(rule 4) accepts it. Nobody reviews it twice, and the check on `main` is green.

After a rebase merge only the last of the new commits has a build; its baseline is found by
walking back along `main` to the nearest commit that has one.

A story is reviewed again on `main` in two cases, because the pair of images is no longer the one
that was approved:

- **The merged commit renders the story differently from the pull request's last build**, by more
  than the few pixels an `unchanged` story may differ by. Stories that render the same way every
  time do not meet this ([prepare your app](prepare-your-app.md)).
- **`main` changed the same story while the pull request was open**, so the story goes from a
  different image than the one the reviewer saw. Updating the branch from `main` before merging
  has the pull request reviewed against the new image instead.

## How long builds are kept

After 90 days (the service can set another number) targus deletes the unchanged stories of a build, and
the page says so. What changed in it, who reviewed it and its counts stay. What a new build may be
compared with is kept whole, however old: the last 100 commits of the default branch that were built, the
newest build of every branch and pull request that is still being built, and every build that was accepted
or still waits for a review. When nobody has built a branch or pull request for 90 days, its last build
loses its unchanged stories too. If it is built again after all, it is compared with the default branch,
and what was approved there stays approved.

## When everything changed at once

If every story in a build shows as changed, something about the capture environment moved, not
your components: a new Xcode or iOS runtime, another simulator device, the other light or dark
mode (shown next to the device), or a font that failed to load. Check the CI runner image before
approving. If the new look is right, **Approve all**, and later builds are compared with the new
images.
