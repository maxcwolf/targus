---
'@targus/cli': minor
---

The project token is only sent over https. An `http://` API address on another machine is refused,
unless `TARGUS_ALLOW_HTTP=1` is set, and a redirect is an error that names the address to use. A
token with a space or a line break in it is reported as such, not as an unreachable API.
