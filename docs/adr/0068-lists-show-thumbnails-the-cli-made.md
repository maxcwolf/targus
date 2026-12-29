# 0068. Lists show thumbnails that the CLI made

## Status

accepted

## Date

2026-12-26

## Context

The library, the rows of a build and a story's history show many captures, each a few centimetres
high, and loaded every one in full. A library of 100 stories of an iPhone 16 was 8.9 MB of pictures.
The server cannot make smaller ones: decoding one capture takes several times the 10 ms of CPU
that the Workers free plan allows a request (ADR 0003).

## Decision

**The CLI makes them.** `makeThumbnail` in core averages the pixels of a capture into a PNG of at
most 480x520 pixels, which is about twice what a card shows: 240x520 for a phone, 480x270 for a web
page of 1280x720. Of a capture more than 2.8 times as tall as wide it keeps the top, since the
whole of it would be a sliver; no phone's screen is as tall. A capture that is no larger than a
thumbnail gets none. Nor does one so wide that its thumbnail would be less than 88 pixels high, such
as a button on a web page: the row of a build would show a blur, and the capture is a small file.

**The server says which it lacks.** `POST /api/builds` answers `missingThumbnails`, next to
`missingImageHashes`: the images that need a thumbnail and have none, of the captures and of the
accepted images they are compared with. A story that differs by a few pixels keeps its accepted image
(ADR 0055), and that is the one the library shows. The CLI makes only those, so a run in which nothing
changed makes none, and a project that was there before gets its thumbnails with its next build. An
accepted image that was not captured again is downloaded for it, once.

**The check does not wait for them.** The CLI sends the results first, and then each thumbnail to
`PUT /api/images/:hash/thumbnail`. When one fails it goes on with the others, unless six fail in a row,
and prints one warning at the end. The next build is asked for what is left.

**A thumbnail belongs to a project.** Images are shared between tenants because the hash proves the
bytes (ADR 0014). Nothing proves that a thumbnail is of its image, so one tenant could choose what
another sees. Each is a file of the project (`project_files`), named by
`project_images.thumbnail_hash`, and is read from
`GET /api/projects/:id/images/:hash/thumbnail`.

**The fallback is on the server.** That route answers with the image itself when the project has no
thumbnail of it. The review UI asks for one address and needs to know nothing else. What stands in for
a thumbnail that is still to come is kept by the browser for five minutes, not a day, and has an
`ETag`, so that asking again does not load it again.

**It goes with its image.** Retention (ADR 0060) keeps a file that is the thumbnail of an image the
project has. When the image is deleted, so is the row that names the thumbnail, and the file goes
when the files of the project are looked at next.

## Consequences

### Positive

- The same library is 1.0 MB, and what loads before scrolling, at 1440 pixels, went from 5.3 MB to
  0.6 MB.
- It works for whatever image a page shows: accepted long ago, of a pruned build, or a baseline.

### Negative

- The first build with this CLI runs about 0.1 s longer per picture, and so does each new picture after
  it. For a project that was there before, that is up to two pictures per story, once.
- A new picture costs one more upload, three more rows written in D1 (a file, its index, and the
  column) and about a tenth more storage.
- Whoever opens a build in the moment its check arrives may still load full images.
- Lists of wide, low web captures load as much as before.
- The diff is never made from a thumbnail, and the snapshot page never shows one.

## Alternatives considered

- **A map from capture to thumbnail in the build's `BuildStories` document** (ADR 0067), as first
  planned. The accepted pictures of a library come from many builds, so the map would have to be
  carried from each build to the next, and is lost with a pruned or failed document. The
  page would have to load it before its first picture. And the CLI would have to make every
  thumbnail in every run, to ask by its hash whether the server has it.
- **One thumbnail per image, shared like the image.** Less storage, but see above.
- **Cloudflare's image resizing.** It is a paid product of one host, and targus also runs elsewhere
  (ADR 0044).
