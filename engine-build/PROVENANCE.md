# Antenna engine provenance

`public/momwire.js` and `public/momwire.wasm` are built by `build.sh` from the
commits and Emscripten version pinned in `versions.env`. Everything specific to
WebAssembly is in this directory. Upstream sources are unmodified except for:

- `patches/sommerfeld-section-floor.patch` (momwire): stops the ground integrals
  subdividing once the error left is negligible. Over wet ground they otherwise
  chase a tolerance that rounding puts out of reach. Results change by about one
  part in 10¹²; the slowest table entries are about 28 times faster. Drop it when
  upstream has an equivalent.

| Artifact | SHA-256 |
|---|---|
| `public/momwire.js` | `e72490bbe22425ed4f4ac4df63aa93776bdb1474b818ea7b9a7c96eddc981ee8` |
| `public/momwire.wasm` | `fdaa85884dac450bc920e210907034c1099cdb1bd462fe60520b4c442d3bd663` |

`build.sh` rewrites this table, and `tests/engineArtifacts.test.ts` checks the
committed files against it on every test run.
