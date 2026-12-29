---
'@targus/cli': patch
---

A story that hangs the app no longer makes the story after it fail too: when a story times out, the app is
asked at once whether it still runs, and is started again if it does not answer within 10 seconds.
