import { type ImprovePromptInput, TextGenerationError } from "@t3tools/contracts";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { resolvePromptImprovementModelSelection } from "@t3tools/shared/serverSettings";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "./TextGeneration.ts";

const OPERATION = "generateImprovedPrompt";
const isTextGenerationError = Schema.is(TextGenerationError);

/** Builds the rewrite prompt: instructions, then the draft the person wrote. */
export function buildPromptImprovementPrompt(draft: string): string {
  return `You improve prompts that a person is about to send to an AI coding agent working in their codebase. Rewrite the draft below into a clearer, more effective prompt.

- Keep the person's intent, voice, and every concrete detail: file paths, code, identifiers, commands, error messages, URLs, numbers, and names.
- Copy @mentions and Markdown links such as [label](target) exactly, character for character. They attach files and context.
- Make the goal explicit. State the acceptance criteria and constraints the draft already implies, and order multi-step work as a short list.
- Do not invent requirements, files, or technologies the draft does not mention. Do not answer the prompt or do the work.
- Keep it about as short as the clarity allows. A clear draft needs only light edits.
- Write in the draft's language, addressed to the agent as the person.

<draft>
${draft}
</draft>

Return only a JSON object with a single "prompt" string containing the improved prompt text. Do not wrap the prompt in Markdown fences, and add no preamble or commentary.`;
}

const WHOLE_FENCE = /^```[^\n`]*\n([\s\S]*?)\n?```$/;

/** Cleans the model's reply; an error when it is empty or drops a context reference the draft had. */
export function normalizeImprovedPrompt(
  draft: string,
  generated: string,
): { readonly prompt: string } | { readonly error: string } {
  let prompt = generated.trim();
  // Models sometimes fence the whole answer; a draft that was itself one fence keeps its fence.
  const fenced = WHOLE_FENCE.exec(prompt);
  if (fenced && !WHOLE_FENCE.test(draft.trim())) prompt = (fenced[1] ?? "").trim();
  if (prompt.length === 0) return { error: "The model returned no prompt." };
  const kept = new Set(collectComposerContextReferences(prompt).map((ref) => ref.contextId));
  const dropped = collectComposerContextReferences(draft).some((ref) => !kept.has(ref.contextId));
  return dropped
    ? { error: "The improved prompt dropped attached context. Try again." }
    : { prompt };
}

export class PromptImprovement extends Context.Service<
  PromptImprovement,
  {
    readonly improve: (
      input: ImprovePromptInput,
    ) => Effect.Effect<{ readonly prompt: string }, TextGenerationError>;
  }
>()("t3/textGeneration/PromptImprovement") {}

const make = Effect.gen(function* () {
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const fileSystem = yield* FileSystem.FileSystem;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  return PromptImprovement.of({
    improve: Effect.fn("PromptImprovement.improve")(
      function* (input) {
        const settings = yield* settingsService.getSettings;
        const providers = yield* providerRegistry.getProviders;
        // Providers run in a working directory; rewriting a draft must not read a checkout.
        const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-prompt-improve-" });
        const generated = yield* textGeneration.generateImprovedPrompt({
          cwd,
          prompt: buildPromptImprovementPrompt(input.prompt),
          modelSelection: resolvePromptImprovementModelSelection(settings, providers),
        });
        const normalized = normalizeImprovedPrompt(input.prompt, generated.prompt);
        if ("error" in normalized) {
          return yield* new TextGenerationError({ operation: OPERATION, detail: normalized.error });
        }
        return normalized;
      },
      Effect.scoped,
      Effect.mapError((cause) =>
        isTextGenerationError(cause)
          ? cause
          : new TextGenerationError({
              operation: OPERATION,
              detail: "Could not prepare prompt improvement.",
              cause,
            }),
      ),
    ),
  });
});

export const layer = Layer.effect(PromptImprovement, make);
