package com.margelo.nitro.app.l3highlights

/**
 * Direct JNI entry point into the bundled @pierre/highlights C lexer (shared with
 * HybridL3Highlights via its mutex) so native Android views like L3MarkdownView can
 * tokenize fenced code blocks without a JS round-trip.
 */
object L3HighlightsNative {
  fun tokenize(source: String, languageId: Int): IntArray? {
    if (languageId <= 0 || source.isEmpty()) return null
    return try {
      nativeTokenize(source.toByteArray(Charsets.UTF_8), languageId)
    } catch (_: UnsatisfiedLinkError) {
      null
    }
  }

  @JvmStatic
  private external fun nativeTokenize(utf8Source: ByteArray, languageId: Int): IntArray?
}
