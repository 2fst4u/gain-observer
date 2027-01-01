#!/usr/bin/env bash
# Build the antenna solver: public/momwire.js and public/momwire.wasm.
#
# Fetches the commits pinned in versions.env into .cache/, applies patches/ to
# momwire, builds both with Emscripten, then records the result in PROVENANCE.md.
# Needs git, cmake, make, python3, a C compiler and the pinned `emcc` on PATH.
set -euo pipefail
cd "$(dirname "$0")"
source ./versions.env

CACHE="$PWD/.cache"
OUTPUT="$PWD/../public"
JOBS="$(getconf _NPROCESSORS_ONLN)"

command -v emcc >/dev/null || {
  echo "emcc is not on PATH. Install Emscripten $EMSCRIPTEN_VERSION with emsdk first." >&2
  exit 1
}
found="$(emcc -dumpversion)"
[[ "$found" == "$EMSCRIPTEN_VERSION" ]] || {
  echo "Emscripten $found is on PATH; versions.env pins $EMSCRIPTEN_VERSION." >&2
  exit 1
}

# Check out exactly one commit. Git verifies the content against its hash.
fetch() {
  local repo="$1" commit="$2" dir="$3"
  [[ -d "$dir/.git" ]] || git init -q "$dir"
  git -C "$dir" cat-file -e "$commit^{commit}" 2>/dev/null ||
    git -C "$dir" fetch -q --depth 1 "$repo" "$commit"
  git -C "$dir" -c advice.detachedHead=false checkout -q --force "$commit"
}

fetch "$MOMWIRE_REPO" "$MOMWIRE_COMMIT" "$CACHE/momwire"
for patch in "$PWD"/patches/*.patch; do
  git -C "$CACHE/momwire" apply "$patch"
done
fetch "$OPENBLAS_REPO" "$OPENBLAS_COMMIT" "$CACHE/openblas"

# Single-threaded, double precision only, with LAPACK translated to C because
# there is no Fortran compiler for WebAssembly. OpenBLAS otherwise compiles
# threaded syrk kernels even in this configuration; the last flag stops that.
OPENBLAS_LIB="$CACHE/openblas/libopenblas.a"
OPENBLAS_STAMP="$CACHE/openblas.built"
if [[ "$(cat "$OPENBLAS_STAMP" 2>/dev/null)" != "$OPENBLAS_COMMIT $EMSCRIPTEN_VERSION" ]]; then
  git -C "$CACHE/openblas" clean -fdxq
  CFLAGS=-msimd128 make -C "$CACHE/openblas" -j"$JOBS" libs netlib \
    CC=emcc HOSTCC=cc AR=emar RANLIB=emranlib TARGET=WASM128_GENERIC \
    NOFORTRAN=1 C_LAPACK=1 NO_SHARED=1 USE_THREAD=0 NUM_THREADS=1 \
    BUILD_SINGLE=0 BUILD_COMPLEX=0 BUILD_DOUBLE=1 BUILD_COMPLEX16=1 \
    USE_SIMPLE_THREADED_LEVEL3=1 >"$CACHE/openblas.log" 2>&1 ||
    { tail -n 30 "$CACHE/openblas.log" >&2; exit 1; }
  echo "$OPENBLAS_COMMIT $EMSCRIPTEN_VERSION" >"$OPENBLAS_STAMP"
fi

MOMWIRE_VERSION="$(sed -n 's/^version = "\(.*\)"$/\1/p' "$CACHE/momwire/pyproject.toml")"
emcmake cmake -S . -B "$CACHE/build" -DCMAKE_BUILD_TYPE=Release \
  -DMOMWIRE_DIR="$CACHE/momwire" -DMOMWIRE_VERSION="$MOMWIRE_VERSION" \
  -DOPENBLAS_LIB="$OPENBLAS_LIB" -DOUTPUT_DIR="$OUTPUT" >/dev/null
cmake --build "$CACHE/build" -j"$JOBS"

python3 record_hashes.py
ls -l "$OUTPUT/momwire.js" "$OUTPUT/momwire.wasm"
