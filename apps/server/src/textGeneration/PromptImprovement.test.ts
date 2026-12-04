import { describe, expect, it } from "vite-plus/test";

import { buildPromptImprovementPrompt, normalizeImprovedPrompt } from "./PromptImprovement.ts";

describe("buildPromptImprovementPrompt", () => {
  it("wraps the draft verbatim and asks for a JSON prompt", () => {
    const prompt = buildPromptImprovementPrompt("fix @src/a.ts\n  keep indent");
    expect(prompt).toContain("<draft>\nfix @src/a.ts\n  keep indent\n</draft>");
    expect(prompt).toContain('single "prompt" string');
  });
});

describe("normalizeImprovedPrompt", () => {
  it("trims the reply and unwraps a fence around the whole answer", () => {
    expect(normalizeImprovedPrompt("fix it", "  Fix the bug.  ")).toEqual({
      prompt: "Fix the bug.",
    });
    expect(normalizeImprovedPrompt("fix it", "```markdown\nFix the bug.\n```")).toEqual({
      prompt: "Fix the bug.",
    });
    const fencedDraft = "```\nlog output\n```";
    expect(normalizeImprovedPrompt(fencedDraft, fencedDraft)).toEqual({ prompt: fencedDraft });
  });

  it("rejects an empty reply or one that drops a context reference", () => {
    const chip = "[a.ts](t3-context://v1/file/file_abc)";
    expect(normalizeImprovedPrompt(`fix ${chip}`, `Fix the bug in ${chip}.`)).toEqual({
      prompt: `Fix the bug in ${chip}.`,
    });
    expect(normalizeImprovedPrompt("fix it", "   ")).toEqual({
      error: "The model returned no prompt.",
    });
    expect(normalizeImprovedPrompt(`fix ${chip}`, "Fix the bug.")).toHaveProperty("error");
  });
});
