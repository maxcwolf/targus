---
'@targus/cli': patch
---

`targus doctor` names `npx @targus/cli` in its fixes until the CLI is installed in the app: `npx targus`
would run whatever npm has under that name. For a server that does not answer it puts the cause beside the
problem and not in the fix, for a server that does not match the CLI it says to upgrade the older one, and a refused token says where to make a new one. The summary of a capture says
`never held still` where it said `unstable`, which is a state that only a build can give a story.
