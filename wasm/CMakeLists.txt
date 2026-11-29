cmake_minimum_required(VERSION 3.20)
project(femm_web_wasm LANGUAGES CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Pinned unmodified upstream FEMM 5.0 (dcm3c/femm-qt)
set(FEMM_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../third_party/femm-qt" CACHE PATH "Path to upstream femm-qt")
set(SOLVER_DIR "${FEMM_ROOT}/solvers")
set(SOLVER_COMMON_DIR "${SOLVER_DIR}/common")
set(TANGLE_DIR "${FEMM_ROOT}/tangle")
set(COMMON_DIR "${FEMM_ROOT}/common")
set(LIBFEMM_DIR "${FEMM_ROOT}/libfemm")

# Extract exact upstream version from third_party/femm-qt/CMakeLists.txt
file(READ "${FEMM_ROOT}/CMakeLists.txt" _upstream_cmake)
string(REGEX MATCH "project\\(femm-qt VERSION ([0-9.]+)" _ver_match "${_upstream_cmake}")
if(CMAKE_MATCH_1)
    set(FEMM_VERSION "${CMAKE_MATCH_1}")
else()
    set(FEMM_VERSION "5.0.0")
endif()

find_package(Git QUIET)
set(BUILD_INFO_IN "${COMMON_DIR}/build_info.cpp.in")
set(BUILD_INFO_CPP "${CMAKE_BINARY_DIR}/generated/build_info.cpp")
execute_process(
    COMMAND "${CMAKE_COMMAND}"
        "-DIN=${BUILD_INFO_IN}"
        "-DOUT=${BUILD_INFO_CPP}"
        "-DGEN_DIR=${CMAKE_BINARY_DIR}/generated"
        "-DSRC_DIR=${FEMM_ROOT}"
        "-DGIT=${GIT_EXECUTABLE}"
        "-DFEMM_VERSION=${FEMM_VERSION}"
        -P "${FEMM_ROOT}/cmake/BuildInfo.cmake"
)
set_source_files_properties("${BUILD_INFO_CPP}" PROPERTIES GENERATED TRUE)

# --- Tangle mesher (MIT, self-contained) ---
add_library(tangle_lib STATIC
    "${TANGLE_DIR}/tangle.cpp"
    "${TANGLE_DIR}/float256.cpp"
)
target_include_directories(tangle_lib PUBLIC "${TANGLE_DIR}")
target_compile_definitions(tangle_lib PRIVATE TANGLE_AS_LIBRARY)
target_compile_options(tangle_lib PRIVATE -O3 -Wall -Wno-unused-variable -Wno-sign-compare -Wno-write-strings)

# --- Common math library (MIT) ---
add_library(femm_common STATIC
    "${COMMON_DIR}/complex.cpp"
    "${COMMON_DIR}/spars.cpp"
    "${COMMON_DIR}/StdAfx.cpp"
    "${COMMON_DIR}/fullmatrix.cpp"
    "${COMMON_DIR}/utf8_io.cpp"
    "${BUILD_INFO_CPP}"
)
target_include_directories(femm_common PUBLIC "${COMMON_DIR}")
target_compile_definitions(femm_common PRIVATE "I=CComplex(0,1)")
target_compile_options(femm_common PRIVATE -O3 -Wall -Wno-unused-variable -Wno-sign-compare -Wno-write-strings)

set(SOLVER_WARNINGS -O3 -Wall -Wno-unused-variable -Wno-unused-but-set-variable -Wno-sign-compare -Wno-write-strings -Wno-unused-result)

# Shared Emscripten linker flags for standalone CLI solver modules (GPL-3.0)
set(SOLVER_EM_LINK_FLAGS
    "-O3"
    "-sMODULARIZE=1"
    "-sEXPORT_ES6=1"
    "-sENVIRONMENT=web,worker,node"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sINITIAL_MEMORY=33554432"
    "-sSTACK_SIZE=4194304"
    "-sFORCE_FILESYSTEM=1"
    "-sEXIT_RUNTIME=0"
    "-sINVOKE_RUN=0"
    "-sEXPORTED_RUNTIME_METHODS=['FS','callMain']"
)
string(JOIN " " SOLVER_EM_LINK_STR ${SOLVER_EM_LINK_FLAGS})

function(add_wasm_solver NAME SDIR)
    add_executable(${NAME} ${ARGN})
    target_include_directories(${NAME} PRIVATE "${SDIR}" "${SOLVER_COMMON_DIR}")
    target_link_libraries(${NAME} PRIVATE tangle_lib femm_common)
    target_compile_options(${NAME} PRIVATE ${SOLVER_WARNINGS})
    target_compile_definitions(${NAME} PRIVATE "I=CComplex(0,1)")
    set_target_properties(${NAME} PROPERTIES
        SUFFIX ".mjs"
        LINK_FLAGS "${SOLVER_EM_LINK_STR} -sEXPORT_NAME=create_${NAME}"
    )
endfunction()

# --- 1. fkn (Magnetics solver, GPL-3.0-or-later) ---
add_wasm_solver(fkn "${SOLVER_DIR}/fkn"
    "${SOLVER_DIR}/fkn/main.cpp"
    "${SOLVER_DIR}/fkn/load_tangle_mesh.cpp"
    "${SOLVER_DIR}/fkn/femmedoccore.cpp"
    "${SOLVER_DIR}/fkn/matprop.cpp"
    "${SOLVER_DIR}/fkn/prob1big.cpp"
    "${SOLVER_DIR}/fkn/prob2big.cpp"
    "${SOLVER_DIR}/fkn/prob3big.cpp"
    "${SOLVER_DIR}/fkn/prob4big.cpp"
    "${SOLVER_DIR}/fkn/mag_dir_eval.cpp"
    "${SOLVER_COMMON_DIR}/expr_eval.cpp"
    "${SOLVER_COMMON_DIR}/cspars.cpp"
)

# --- 2. belasolv (Electrostatics solver, GPL-3.0-or-later) ---
add_wasm_solver(belasolv "${SOLVER_DIR}/belasolv"
    "${SOLVER_DIR}/belasolv/main.cpp"
    "${SOLVER_DIR}/belasolv/load_tangle_mesh.cpp"
    "${SOLVER_DIR}/belasolv/femmedoccore.cpp"
    "${SOLVER_DIR}/belasolv/prob1big.cpp"
)

# --- 3. hsolv (Heat Flow solver, GPL-3.0-or-later) ---
add_wasm_solver(hsolv "${SOLVER_DIR}/hsolv"
    "${SOLVER_DIR}/hsolv/main.cpp"
    "${SOLVER_DIR}/hsolv/load_tangle_mesh.cpp"
    "${SOLVER_DIR}/hsolv/hsolvdoc.cpp"
    "${SOLVER_DIR}/hsolv/prob1big.cpp"
)

# --- 4. csolv (Current Flow solver, GPL-3.0-or-later) ---
add_wasm_solver(csolv "${SOLVER_DIR}/csolv"
    "${SOLVER_DIR}/csolv/main.cpp"
    "${SOLVER_DIR}/csolv/load_tangle_mesh.cpp"
    "${SOLVER_DIR}/csolv/femmedoccore.cpp"
    "${SOLVER_DIR}/csolv/prob1big.cpp"
    "${SOLVER_COMMON_DIR}/cspars.cpp"
)

# --- 5. femm_core (MIT: tangle mesher + libfemm docs/postproc/DXF/makeabc + Embind) ---
add_executable(femm_core
    "${CMAKE_CURRENT_SOURCE_DIR}/femm_core_bindings.cpp"
    "${LIBFEMM_DIR}/document.cpp"
    "${LIBFEMM_DIR}/mag_document.cpp"
    "${LIBFEMM_DIR}/elec_document.cpp"
    "${LIBFEMM_DIR}/heat_types.cpp"
    "${LIBFEMM_DIR}/heat_document.cpp"
    "${LIBFEMM_DIR}/curr_types.cpp"
    "${LIBFEMM_DIR}/curr_document.cpp"
    "${LIBFEMM_DIR}/results_doc.cpp"
    "${LIBFEMM_DIR}/elec_results_doc.cpp"
    "${LIBFEMM_DIR}/heat_results_doc.cpp"
    "${LIBFEMM_DIR}/curr_results_doc.cpp"
    "${LIBFEMM_DIR}/dxf_io.cpp"
    "${LIBFEMM_DIR}/femm_makeabc.cpp"
)
target_include_directories(femm_core PRIVATE
    "${LIBFEMM_DIR}"
    "${COMMON_DIR}"
    "${TANGLE_DIR}"
    "${SOLVER_DIR}/fkn"
)
target_link_libraries(femm_core PRIVATE tangle_lib femm_common)
target_compile_options(femm_core PRIVATE -O3 -Wall -Wno-unused-variable -Wno-sign-compare -Wno-write-strings -Wno-unused-result)

set(CORE_EM_LINK_FLAGS
    "-O3"
    "--bind"
    "-sMODULARIZE=1"
    "-sEXPORT_ES6=1"
    "-sEXPORT_NAME=create_femm_core"
    "-sENVIRONMENT=web,worker,node"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sINITIAL_MEMORY=33554432"
    "-sSTACK_SIZE=4194304"
    "-sFORCE_FILESYSTEM=1"
    "-sEXPORTED_RUNTIME_METHODS=['FS']"
)
string(JOIN " " CORE_EM_LINK_STR ${CORE_EM_LINK_FLAGS})
set_target_properties(femm_core PROPERTIES
    SUFFIX ".mjs"
    LINK_FLAGS "${CORE_EM_LINK_STR}"
)
