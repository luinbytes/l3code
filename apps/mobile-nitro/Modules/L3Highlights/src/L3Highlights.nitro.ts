import { Android, iOS, type HybridObject } from "nitro-core";

export * from "#nitro/L3Highlights";

/** apps/mobile's @pierre/highlights lexer (modules/l3-highlights), compiled to C with wasm2c. */
@iOS({
  language: "c++",
  implementation: { include: '"HybridL3Highlights.hpp"', className: "HybridL3Highlights" },
})
@Android({
  language: "c++",
  implementation: { include: '"HybridL3Highlights.hpp"', className: "HybridL3Highlights" },
})
export declare class L3Highlights extends HybridObject {
  public constructor();

  /**
   * Lexes `source` with @pierre/highlights language `language`. Returns
   * `(endUtf16, tokenId)` uint32 pairs, where token ID 0xffffffff ends a line,
   * or undefined when the lexer could not run.
   */
  tokenize(source: string, language: number): ArrayBuffer | undefined;
}
