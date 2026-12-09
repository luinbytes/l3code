import { TextGenerationError } from "@l3tools/contracts";
import * as Schema from "effect/Schema";

/**
 * Watches one Improve prompt run so a late result touches only the draft it started from.
 * The composer calls `dispose` when it shows another draft, unmounts, or leaves the screen;
 * `subscribe` fires on draft store changes, so an edit counts even if it is later undone.
 */
export function watchPromptImprovement(input: {
  readonly readText: () => string;
  readonly subscribe: (listener: () => void) => () => void;
}) {
  const original = input.readText();
  let edited = false;
  let disposed = false;
  const unsubscribe = input.subscribe(() => {
    if (input.readText() !== original) edited = true;
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
  };
  return {
    original,
    dispose,
    /** "gone": the run was disposed, so its result must not surface. */
    finish: (): "gone" | "edited" | "current" => {
      if (disposed) return "gone";
      dispose();
      return edited || input.readText() !== original ? "edited" : "current";
    },
  };
}

/** How long an automatic improvement may hold a send before the draft goes out as written. */
export const PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS = 30_000;

/**
 * Settles an Improve prompt run that a send started. Only "gone" cancels the send; every other
 * outcome sends, and only "improved" replaces the draft first, so a failure, a timeout, or an
 * edit made while improving sends the draft as it stands.
 */
export async function settlePromptImprovementForSend(input: {
  readonly watch: ReturnType<typeof watchPromptImprovement>;
  readonly response: Promise<{ readonly prompt: string } | { readonly failure: string }>;
  readonly timeoutMs: number;
}): Promise<
  | { readonly _tag: "gone" | "edited" | "timedOut" }
  | { readonly _tag: "improved"; readonly prompt: string }
  | { readonly _tag: "failed"; readonly failure: string }
> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    // @effect-diagnostics-next-line globalTimers:off - The composer awaits this outside an Effect runtime.
    timer = setTimeout(() => resolve(null), input.timeoutMs);
  });
  const settled = await Promise.race([input.response, deadline]);
  clearTimeout(timer);
  const state = input.watch.finish();
  if (state === "gone") return { _tag: "gone" };
  if (settled === null) return { _tag: "timedOut" };
  if ("failure" in settled) return { _tag: "failed", failure: settled.failure };
  return state === "edited" ? { _tag: "edited" } : { _tag: "improved", prompt: settled.prompt };
}

const isTextGenerationError = Schema.is(TextGenerationError);

/** The server's reason without the operation name a TextGenerationError message carries. */
export const promptImprovementFailureDetail = (error: unknown) =>
  isTextGenerationError(error) ? error.detail : null;
