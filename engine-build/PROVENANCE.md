# Antenna engine provenance

`public/momwire.js` and `public/momwire.wasm` are built by `build.sh` from the
commits and Emscripten version pinned in `versions.env`. Upstream sources are
not modified; everything specific to WebAssembly is in this directory.

| Artifact | SHA-256 |
|---|---|
| `public/momwire.js` | `e72490bbe22425ed4f4ac4df63aa93776bdb1474b818ea7b9a7c96eddc981ee8` |
| `public/momwire.wasm` | `5a8ed22991931655e7b3c04535387167f8cc0e1d280a48995cdf097ad98239dd` |

`build.sh` rewrites this table, and `tests/engineArtifacts.test.ts` checks the
committed files against it on every test run.
