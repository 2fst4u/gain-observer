# Builds the antenna solver (momwire) as one WebAssembly module.
#
# Run through build.sh, which fetches the pinned sources. momwire's own
# standalone/CMakeLists.txt targets native executables, so this file compiles
# the same C++ cores, unmodified, behind engine.cpp instead.
cmake_minimum_required(VERSION 3.20)
project(gain_observer_engine LANGUAGES CXX)

set(MOMWIRE_DIR "" CACHE PATH "momwire checkout")
set(OPENBLAS_LIB "" CACHE FILEPATH "static OpenBLAS built for WebAssembly")
set(OUTPUT_DIR "" CACHE PATH "where momwire.js and momwire.wasm go")

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS ON)

set(CORE ${MOMWIRE_DIR}/src/momwire)
# The `bspline_nec42` source list of momwire's standalone/CMakeLists.txt: the
# B-spline basis behind a NEC-4.2 deck reader and printout.
set(CORE_SOURCES
  _accel_razor_cplx.cpp
  _accel_sinusoidal_cplx.cpp
  _bend_bs2_core.cpp
  _bspline_core.cpp
  _bspline_crossing_core.cpp
  _bspline_fill_core.cpp
  _bspline_front_core.cpp
  _bspline_nec4_run_core.cpp
  _bspline_pair_reuse_core.cpp
  _cpu_count_core.cpp
  _exact_kernel_coaxial_core.cpp
  _exact_kernel_point_core.cpp
  _exact_kernel_series_core.cpp
  _near_buried_core.cpp
  _near_interface_core.cpp
  _near_interface_eval.cpp
  _near_interface_point_core.cpp
  _nec4_build_core.cpp
  _nec4_deck_core.cpp
  _nec4_printout_core.cpp
  _nec4_run_core.cpp
  _nec4_seam_core.cpp
  _nec5_bspline_printout_core.cpp
  _nec5_bspline_seam_core.cpp
  _nec5_deck_core.cpp
  _nec5_printout_core.cpp
  _nec5_razor_printout_core.cpp
  _nec5_razor_seam_core.cpp
  _nec5_seam_core.cpp
  _pair_reuse_core.cpp
  _razor_bend_core.cpp
  _razor_buried_core.cpp
  _razor_core.cpp
  _razor_crossing_core.cpp
  _razor_exact_core.cpp
  _razor_front_core.cpp
  _razor_pair_reuse_core.cpp
  _razor_solve_core.cpp
  _razor_t2_core.cpp
  _razor_wire_loading_core.cpp
  _remainder_graded_core.cpp
  _sin_pair_reuse_core.cpp
  _sinusoidal_core.cpp
  _sinusoidal_crossing_core.cpp
  _sinusoidal_fill_core.cpp
  _sinusoidal_front_core.cpp
  _sinusoidal_galerkin_core.cpp
  _sinusoidal_nec4_core.cpp
  _sinusoidal_run_core.cpp
  _sinusoidal_transmitted_core.cpp
  _somm_below_fill_core.cpp
  _somm_below_grid_core.cpp
  _somm_below_proj_core.cpp
  _somm_field_core.cpp
  _somm_grid_core.cpp
  _somm_kernel_core.cpp
  _somm_pairs_core.cpp
  _somm_proj_core.cpp
  _somm_remainder_core.cpp
  _somm_transmitted_core.cpp
)
list(TRANSFORM CORE_SOURCES PREPEND ${CORE}/)

add_executable(momwire
  engine.cpp
  lapack_adapter.cpp
  ${MOMWIRE_DIR}/standalone/route_bs2.cpp
  ${CORE_SOURCES})
target_include_directories(momwire PRIVATE
  ${CORE} ${MOMWIRE_DIR}/standalone ${MOMWIRE_DIR}/extern/xsf/include)
target_compile_definitions(momwire PRIVATE
  NDEBUG
  MW_ROUTE_NEC4=1
  MW_BLAS_PREFIX=go_
  MOMWIRE_VERSION="${MOMWIRE_VERSION}")
# momwire's release flags, its SSE2 kernels mapped to WebAssembly SIMD.
target_compile_options(momwire PRIVATE
  -O3 -fno-math-errno -ffp-contract=off -fno-strict-overflow -fopenmp-simd
  -msimd128 -msse2 -fwasm-exceptions
  # 64-bit counts initialise 32-bit extents here; deck sizes are far below 2^31.
  -Wno-c++11-narrowing
  -include ${CMAKE_CURRENT_SOURCE_DIR}/wasm_compat.h)
target_link_libraries(momwire PRIVATE ${OPENBLAS_LIB})
target_link_options(momwire PRIVATE
  -O3 -fwasm-exceptions
  # A mismatched LAPACK signature is a trap at run time, so fail the link.
  -Wl,--fatal-warnings
  -sMODULARIZE=1 -sEXPORT_ES6=1
  -sENVIRONMENT=web,worker,node
  -sFILESYSTEM=0
  -sALLOW_MEMORY_GROWTH=1
  -sSTACK_SIZE=2MB
  # The site's CSP allows wasm but not eval.
  -sDYNAMIC_EXECUTION=0
  -sEXPORTED_FUNCTIONS=_solve,_output,_error,_malloc,_free
  -sEXPORTED_RUNTIME_METHODS=ccall,UTF8ToString)
set_target_properties(momwire PROPERTIES
  SUFFIX .js RUNTIME_OUTPUT_DIRECTORY ${OUTPUT_DIR})
