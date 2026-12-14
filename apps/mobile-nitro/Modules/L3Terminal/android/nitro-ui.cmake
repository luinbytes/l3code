set(L3_REPO_ROOT "${CMAKE_CURRENT_LIST_DIR}/../../../../..")
set(L3_GHOSTTY_JNILIBS "${L3_REPO_ROOT}/apps/mobile/modules/l3-terminal/android/src/main/jniLibs")

add_library(l3-ghostty-vt SHARED IMPORTED)
set_target_properties(
  l3-ghostty-vt
  PROPERTIES IMPORTED_LOCATION "${L3_GHOSTTY_JNILIBS}/${ANDROID_ABI}/libghostty-vt.so"
)

target_include_directories(
  L3Terminal
  PRIVATE "${L3_REPO_ROOT}/native/libghostty-vt/include"
)

target_link_libraries(L3Terminal l3-ghostty-vt log)

# L3Terminal is linked into NitroUIRuntime as a STATIC archive without --whole-archive,
# so lld drops L3TerminalJni.cpp.o because its Java_* JNI exports are only resolved via dlsym.
target_sources(
  NitroUIRuntime
  PRIVATE "${CMAKE_CURRENT_LIST_DIR}/src/main/cpp/L3TerminalJni.cpp"
)
target_include_directories(
  NitroUIRuntime
  PRIVATE "${L3_REPO_ROOT}/native/libghostty-vt/include"
)
target_link_libraries(NitroUIRuntime PRIVATE l3-ghostty-vt log)
