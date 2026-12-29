# Releasing the packages

For maintainers. `@targus/core`, `@targus/cli` and `@targus/react-native` are published to npm together,
with one version ([ADR 0073](adr/0073-the-packages-are-released-together-by-a-maintainer.md)). Nothing publishes by itself: the
[release workflow](../.github/workflows/release.yml) has to be started by hand, by somebody with the
Maintain or Admin role on the repository.

> [!IMPORTANT]
> Nothing has been published yet, and the workflow has never run. Do [Before the first release](#before-the-first-release)
> once.

## Make a release

1. **Turn the changesets into a version**, on a branch:

   ```sh
   yarn changeset version
   yarn install
   ```

   It deletes the files in `.changeset/`, sets one version in the three `package.json` files and writes their
   changelogs. Read those: users do.

2. **Merge it** as a pull request with the title `chore: release <version>`.

3. **Rehearse.** In GitHub, under Actions, start **release** on the default branch and leave **publish**
   unticked. It runs `yarn check` and packs the three packages as npm would get them. This publishes
   nothing, so nobody has to approve it.

4. **Publish.** Start it again with **publish** ticked, and approve the job in the `npm` environment. It
   publishes the packages that npm does not have yet, tags the commit `v<version>` and makes a GitHub
   release.

If npm takes one package and then fails, start the workflow again: it publishes what is missing. npm never
takes a version a second time, so a mistake in a published one is fixed by the next version.

The workflow stops when a changeset is left, when the versions differ, or when it does not run on the
default branch. To see that on your machine:

```sh
node scripts/release-ready.mjs
```

### See what would be published

```sh
yarn workspaces foreach --all --no-private npm publish --dry-run --access public
```

Only with Yarn. npm would publish `workspace:*` as the version of `@targus/core`, and nobody could install
that, so `npm pack` and `npm publish` are refused by `scripts/check-packer.mjs`.

## The GitHub Action

`action.yml` is used from this repository, by tag: `uses: maxcwolf/targus@v<version>`. The tag of a release
is enough. If you promise people a moving tag such as `v1`, move it by hand after each release.

## Before the first release

1. **Decide on the names.** On 2026-12-26 nobody had `@targus/cli`, `@targus/core`, `@targus/react-native` or `targus`
   on npm. Make the organization `targus` there for the first three. Targus is also the name of a known maker of
   laptop bags, so find out whether you may use it before people depend on it.
2. **Take the plain name `targus` too**, with an empty package that points to `@targus/cli`. `npx targus`
   in a project without the CLI runs whatever has that name, with the project's token in its
   environment.
3. **Make the environment `npm`** in the repository's settings, *before* the workflow runs: GitHub makes a
   missing one by itself, without any protection. Give it required reviewers, allow only the default branch, and add
   the secret `NPM_TOKEN`, a token of npm that may publish these packages and nothing else.
4. **Shorten the first changelog.** The changesets so far tell of changes between versions that nobody
   had, about 40 KB of them. Run `yarn changeset version`, then replace what it wrote by "First release".
5. **Take out the notes that say the packages are not on npm.** `grep -rn "not on npm\|on npm yet\|are on npm\|published yet" docs packages/*/README.md`
   finds them.
