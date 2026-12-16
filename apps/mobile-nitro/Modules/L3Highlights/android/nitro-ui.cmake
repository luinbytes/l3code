set(L3H_LEXER "${CMAKE_CURRENT_LIST_DIR}/../lexer")

add_library(L3HighlightsLexer STATIC
  "${L3H_LEXER}/l3_highlights.c"
  "${L3H_LEXER}/Vendor/highlights/highlights.c"
  "${L3H_LEXER}/Vendor/wasm2c/wasm-rt-impl.c"
  "${L3H_LEXER}/Vendor/wasm2c/wasm-rt-mem-impl.c"
)

set_target_properties(L3HighlightsLexer PROPERTIES
  C_STANDARD 99
  C_EXTENSIONS ON
)

target_include_directories(L3HighlightsLexer
  PUBLIC "${L3H_LEXER}/include"
  PRIVATE
    "${L3H_LEXER}"
    "${L3H_LEXER}/Vendor"
    "${L3H_LEXER}/Vendor/highlights"
    "${L3H_LEXER}/Vendor/wasm2c"
)

# Plain malloc memory with explicit bounds checks: no guard-page signal handlers competing with ART.
target_compile_definitions(L3HighlightsLexer PRIVATE
  WASM_RT_USE_MMAP=0
  WASM_RT_MEMCHECK_BOUNDS_CHECK=1
  WASM_RT_SKIP_SIGNAL_RECOVERY=1
)

# Generated lexers are several times slower unoptimized, so Debug builds use -O2 too.
target_compile_options(L3HighlightsLexer PRIVATE -O2)

target_link_libraries(L3Highlights L3HighlightsLexer)
