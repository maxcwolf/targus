# Review changes

When a pull request changes how a story looks, its `targus/ios` check says how many changes
await review. Clicking the check on the pull request opens the build in the targus review UI. Each platform
reports its own check, named after it (`targus/ios`, and `targus/web` or `targus/android` once
those are captured), and has its own baselines; branch protection requires each one separately.

## Who can review

Sign in with GitHub. You can review a project's builds when you are a member of the GitHub
organization that owns the repository. For a repository on a personal account, its owner
reviews.

The menu under your name in the top right has the **Theme** (light, dark, or the one your system
uses, which is the default), the keyboard shortcuts and **Sign out**. The theme is kept in this
browser. Captures are shown on the same neutral background in both.

## The build page

The counters across the top are also filters: **Stories**, **Changes**, **Approved**,
**Denied** and **Unreviewed**, with **New**, **Removed** and **Changed** under **More**. When a
build has them, **Errors**, **Unstable** and **Skipped** are there too. The page opens on
**Unreviewed**, or on **Errors** when a story failed to render: that is what keeps the check red.
**Find stories** narrows any filter to the stories with those words in their component, name, id
or variant. The filter and the search are part of the address, so a copied link shows the same
stories.

The header shows the platform and device, the PR, the commit with its CI job, and the baseline
build the build was compared with. A line above it says when a newer build of the branch is the one
to review, and when there was nothing to compare with: in a project's first build, or on a pull
request whose starting point has no build yet. While a run is still capturing, the page refreshes
by itself.

Each row has a small picture of the story. The variants of one story, such as `dark`, are listed
under its name. Opening a story and coming back, with `Esc` or the arrow, returns to its row.

**Approve all** approves every change still pending in the build, whatever the filter shows. If someone else decides one of
them while it runs, their decision stands and the result says how many were left that way.

You can also decide from the table without opening a snapshot. Each changed or new story has a
**Deny** and an **Approve** button on its row; the one it already has is shown pressed, and the
other changes the decision. A component's row has **Deny N** and **Approve N**, which decide
every story under it that is still unreviewed and leave the ones already decided alone. So do the
same buttons on a story with several variants. A decision that could not be saved is listed at
the top of the page and on its row until it goes through.

## The snapshot viewer

Open a story to compare it with its baseline. The title names the variant when it is not the default
one, and **Variants** links the story's other captures in the build (dark, larger text).

- **1 up**: one image at a time. `s` switches between the new image and the baseline; on a touch
  screen, tap the image, or swipe to either side. Each story opens on its new image.
- **2 up**: baseline and new side by side. They zoom and scroll as one.
- **Slider**: drag across the image to wipe from one to the other.
- **Diff**: marks the changed pixels on top of the new image, in every mode. Once it is on,
  choose how: **Highlight** tints them, **Focus** dims everything else and leaves them as
  captured, **Strobe** blinks the tint so a small change is easy to find. The opacity slider sets
  how strong the mark is.
- **Go to change** (the target icon): zooms to the first area that changed, and to the next one each
  time after that.
- **Zoom**: `+` and `-`, up to 800%. A pinch, or the wheel with Ctrl or Cmd held, zooms around the
  pointer. Drag, or scroll, to move a zoomed image. **Fit** shows the whole image again, and every
  story opens that way.
- **100%** is the size the images had on the device: each is divided by the pixel ratio it was
  captured at, so a 3x iOS capture is shown at a third of its pixel width and height.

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
| `1`       | 1 up                                     |
| `2`       | 2 up                                     |
| `3`       | toggle the diff                          |
| `s`       | in 1 up, switch between new and baseline |
| `c`       | zoom to the change, then to the next one |
| `+` / `-` | zoom in and out                          |
| `0`       | fit the image to the pane                |
| `Esc`     | back to the build, at this story's row   |
| `?`       | list every shortcut, on any page         |

In the **Unreviewed** filter, a decision moves straight on to the next snapshot that is still
pending, so `a`, `a`, `d`, `a` walks through a build. The list of stories stays as it was when you
started: a decided story keeps its place, so `k` goes back to it to change the decision, and stories
you skipped come round again at the end. After the last decision the page says how many changes were
approved and denied, with a link to the build.

A decision waits until the images on screen have loaded. If one fails, **Retry** asks for it again.

On a phone the viewer opens in **1 up**, with **Deny** and **Approve** at the bottom of the screen.
There and on a tablet, **Stories** opens the list that a wide screen shows on the left.

Every decision updates the check at once:

| Build                                         | Check                                    |
| --------------------------------------------- | ---------------------------------------- |
| changes still pending                         | pending: "N changes awaiting review"     |
| every change approved                         | success: "All visual changes approved"   |
| nothing changed                               | success: "No visual changes"             |
| at least one change denied                    | failure: "N changes denied"              |
| at least one story threw while rendering      | failure: "N stories failed to render"    |

Denying is not final. Approve the story later, or push a fix: the next build is compared again.

### History

Under the viewer, **History** lists every build in which this story was new, changed, removed,
unstable or failed to render, on any branch, newest first, with what the reviewer decided. Builds
where it was unchanged are left out. Click a row to open the story in that build. The library
shows the same list under a story's accepted captures.

## The library

**Library** is your Storybook as pictures: every story as it was last accepted on the default
branch, without opening a build. The list on the left has the folders and components of your story
titles, with one row per story and the number of its variants; the search box also finds a variant,
such as `dark`. With more than one platform, the switch at the top picks whose stories are listed.

A story's page shows all of its captures side by side: each variant (dark mode, a larger text size,
a mode of your own), then the same story on your other platforms. They are all drawn at one scale,
so a tablet is larger than a phone. Pick a variant to see its history and to get a link to it.

- **Fit** and **100%** work as in the snapshot viewer. A web capture is only fitted to the width.
- **Frame** draws a device around the screens of a phone or tablet. It is only a drawing: nothing
  but the corners of the capture is covered.
- `j` / `→` and `k` / `←` go to the next and previous story, `Esc` back to all of them.

On a phone or tablet, **Stories** opens the list, and the captures are a strip to swipe through.

## How baselines and approvals work

These rules decide what each build is compared with, and when you are asked to review:

1. **A pull request is compared with where it started.** Its baseline is the most recent
   accepted build on the commit where the branch left `main` (the merge base), or on the nearest
   commit before it that has one. Changes that landed on `main` after you branched do not show up
   in your review.
2. **Each approval is remembered as "this story went from image A to image B".** A later build on
   any branch with the same change for the same story is approved automatically, so re-pushing a
   PR or rebasing it does not ask for the same review twice.
3. **Merging accepts what was approved.** The build on `main` after the merge applies the PR's
   approvals and becomes the baseline for later pull requests. A change that reaches `main`
   without an approval stays pending there, so it still gets reviewed. This holds for a merge
   commit, a squash merge and a rebase merge alike ([below](#squash-and-rebase-merges)).
4. **A story that errors keeps its old baseline.** It fails the build until a later build renders
   it again.
5. **`removed` and `unstable` never block the check.** They are shown so you can notice a story
   that disappeared, or one that never held still. A story is `unstable` when only the part that
   keeps moving differs. A difference in the part that held still is `changed`, so a regression
   beside a spinner is reviewed.
6. **An unstable capture never becomes the baseline.** Nobody reviewed it, so the story keeps its
   previous accepted image. The next build that captures it stably compares against that image,
   and any difference is `changed` and reviewed as usual.

The comparison itself is pixel-based: a story is `unchanged` when at most 20 of its pixels differ,
and `changed` otherwise (the 20 is a [project setting](project-settings.md#general)). That is a number of pixels, not a share of the image, so one changed label
on a full phone screen is a change. A capture that is wider, narrower, taller or shorter than its
baseline is always `changed`. Two pixels differ when their colours are further apart than a small
tolerance (0.063, the default Chromatic uses), and differences that are only anti-aliasing are not
counted. A story can set both, with
[`diffThreshold` and `diffIncludeAntiAliasing`](../reference/story-parameters.md#how-a-story-is-compared).
On iOS the home indicator, the bar at the bottom that the system draws over every app, is not
compared.

## Squash and rebase merges

A squash merge or a rebase merge puts new commits on `main`, and git no longer connects them to
the pull request's commits. targus does not use that connection. The build of `main` after the
merge is compared with the previous build of `main`, so a story the pull request changed shows as
changed again, from the same image to the same image, and the approval given on the pull request
(rule 2) accepts it. Nobody reviews it twice, and the check on `main` is green.

After a rebase merge only the last of the new commits has a build; its baseline is found by
walking back along `main` to the nearest commit that has one.

A story is reviewed again on `main` in two cases, because the pair of images is no longer the one
that was approved:

- **The merged commit renders the story differently from the pull request's last build**, even
  by a few pixels. Stories that render the same way every time do not meet this
  ([prepare your app](prepare-your-app.md)).
- **`main` changed the same story while the pull request was open**, so the story goes from a
  different image than the one the reviewer saw. Updating the branch from `main` before merging
  has the pull request reviewed against the new image instead.

## When everything changed at once

If every story in a build shows as changed, something about the capture environment moved, not
your components: a new Xcode or iOS runtime, another simulator device, the other light or dark
mode (shown next to the device), or a font that failed to load. Check the CI runner image before
approving. If the new look is right, **Approve all**, and the next build on `main` becomes the new
baseline.
