---
'@targus/core': patch
---

The contracts refuse a NUL character or half of a surrogate pair in a build's target, runtime, CLI version
and CI address, and in the names of projects and tokens. They also refuse a pull request number, an image
size or a count of pixels above 2,147,483,647. No database takes any of them.
