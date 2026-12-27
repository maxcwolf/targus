---
'@targus/cli': patch
---

`targus init` sets up an app that is already set up for Chromatic, so that both work: the Storybook UI is
hidden during a capture, and the app connects to this Mac. Before, the build scripts told the app to use a
secure connection, and it never connected.

`init` also points to the guide for EAS Workflows, and the workflow it writes builds a bare app again when
a patch, a podspec or a native module beside the app changes, or the build script itself.
