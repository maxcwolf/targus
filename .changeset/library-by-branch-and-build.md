---
'@targus/core': minor
---

`@targus/core`: contracts to browse any branch or build.

- `GetLibraryQuery` takes `branch` or `build`, and `GetLibraryResponse` says in `basis` whether its
  images are the `accepted` ones or what a build `captured`, and lists the `branches` to pick from, and the newest
  `builds` of the branch shown. With `basis: 'accepted'` a `build` shows what is accepted as of it.
- `LibraryStory` has the `snapshotId`, `state`, `review`, `error`, `width` and `height` of the story in
  the build shown. Its `imageHash` can be null: a captured story that errored and never had an image.
  `libraryStories` still gives accepted stories, which always have one (`AcceptedStory`);
  `capturedStories` is new.
- `ListBuildsQuery` filters by `branch`, `platform`, `status` and `pr`, and `ListBranchesResponse` is
  the answer of `GET /api/projects/:id/branches`.
