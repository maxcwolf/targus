// @ts-check
// Runs before a published package is packed (`prepack`). Only Yarn writes the manifest that a
// published package needs: it puts a version in place of `workspace:*` and takes the exports of
// `publishConfig`. The one npm packs would install nowhere, so npm is refused (ADR 0073).
// eslint-disable-next-line no-restricted-properties -- the packer says who it is in this variable only
if (!(process.env.npm_config_user_agent ?? '').startsWith('yarn/')) {
  console.error(
    'error: pack and publish this package with Yarn: npm would publish `workspace:*` as a dependency.\n' +
      '  a release is made by the workflow, see docs/releasing.md',
  );
  process.exitCode = 1;
}
