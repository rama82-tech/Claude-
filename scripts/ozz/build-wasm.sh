#!/usr/bin/env bash
# Builds the ozz-animation runtime + native/ozz/ozz_runtime.cc to a single-file WebAssembly ES module.
# Needs: emsdk (EMSDK=/path/to/emsdk, activated), cmake >= 3.30, ninja, and the ozz-animation 0.17 source (OZZ_SRC).
set -euo pipefail
: "${EMSDK:?set EMSDK to the emsdk directory}" "${OZZ_SRC:?set OZZ_SRC to the ozz-animation checkout}"
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
BUILD="${OZZ_BUILD:-$HERE/build/ozz-wasm}"
source "$EMSDK/emsdk_env.sh" >/dev/null
mkdir -p "$BUILD"
emcmake cmake -G Ninja -S "$OZZ_SRC" -B "$BUILD" -DCMAKE_BUILD_TYPE=Release \
  -Dozz_build_tools=OFF -Dozz_build_fbx=OFF -Dozz_build_gltf=OFF -Dozz_build_samples=OFF -Dozz_build_howtos=OFF \
  -Dozz_build_tests=OFF -Dozz_build_simd_ref=ON -Dozz_build_postfix=OFF
cmake --build "$BUILD" --target ozz_animation ozz_base
EXPORTS='["_malloc","_free","_ozz_load_skeleton","_ozz_skeleton_joint_count","_ozz_skeleton_joint_name","_ozz_load_animation","_ozz_animation_duration","_ozz_create_instance","_ozz_evaluate"]'
em++ -O2 -std=c++17 -I"$OZZ_SRC/include" "$HERE/native/ozz/ozz_runtime.cc" \
  "$(find "$BUILD" -name 'libozz_animation*.a' | head -1)" "$(find "$BUILD" -name 'libozz_base*.a' | head -1)" \
  -o "$HERE/src/anim/vendor/ozz.js" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sSINGLE_FILE=1 -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=web,node \
  -sEXPORTED_FUNCTIONS="$EXPORTS" -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAPF32","UTF8ToString"]'
echo "built $HERE/src/anim/vendor/ozz.js"
