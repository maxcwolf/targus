---
'@targus/core': minor
'@targus/cli': minor
---

`targus run` makes a small version of each new capture and uploads it, so that the library, the rows of
a build and a story's history load faster: about a tenth of what they did for screens of a phone. The
server says which it lacks (`missingThumbnails` in the answer to `POST /api/builds`); an older server
asks for none. They are sent after the results, so the check does not wait for them. If some cannot be
stored, the run says so and the next one sends them.
