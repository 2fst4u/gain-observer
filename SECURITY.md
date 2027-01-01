# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue or pull
request. Use GitHub's private reporting form:

**[Report a vulnerability](https://github.com/2fst4u/gain-observer/security/advisories/new)**

(also under the repository's **Security** tab, **Report a vulnerability**).
Only the maintainer sees the report. Include what you found, how to reproduce
it, and what an attacker could do with it.

This is a one-person project, so replies come on a best-effort basis. You
should hear back within a week. Once a fix ships, the advisory is published
with credit to you, unless you'd rather stay anonymous.

## Supported versions

Only the live site, [www.gain.observer](https://www.gain.observer/), and the
current `main` branch are supported. Fixes are deployed there; older builds are
not patched.

## Scope

The web app and its Cloudflare Worker in this repository. The bundled momwire
engine (`momwire.wasm`) is in scope for how this app builds and uses it; a flaw in
momwire itself is better reported to its authors as well.
