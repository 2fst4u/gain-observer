// Force-included into every momwire source (see CMakeLists.txt).
//
// Emscripten maps the SSE2 intrinsics to WebAssembly SIMD, with two gaps:
// momwire includes <immintrin.h> only when an x86 macro is defined, and
// WebAssembly has no floating-point control register. momwire sets that
// register only to flush subnormals to zero, which is a speed-up, not part of
// the result, so ignoring the write is safe.
#pragma once

#include <emmintrin.h>

static inline void _mm_setcsr(unsigned int) {}
