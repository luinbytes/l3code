import { TextGenerationError } from "@l3tools/contracts";
import * as Schema from "effect/Schema";

/**
 * Watches one Improve prompt run so a late result touches only the draft it started from.
 * `subscribe` fires on draft store changes, so an edit counts even if it is later undone, and a
 * draft emptied meanwhile (stashed, cleared, sent) is gone: a send never takes the next message.
 */
export function watchPromptImprovement(input: {
  readonly readText: () => string;
  readonly subscribe: (listener: () => void) => () => void;
}) {
  const original = input.readText();
  const { promise: gone, resolve: signalGone } = Promise.withResolvers<null>();
  let edited = false;
  let emptied = false;
  let disposed = false;
  const unsubscribe = input.subscribe(() => {
    const text = input.readText();
    if (text !== original) edited = true;
    if (text.trim().length === 0) {
      emptied = true;
      signalGone(null);
    }
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    signalGone(null);
  };
  return {
    original,
    gone,
    dispose,
    /** "gone": the run was disposed or its draft emptied, so its result must not surface. */
    finish: (): "gone" | "edited" | "current" => {
      if (disposed) return "gone";
      dispose();
      if (emptied) return "gone";
      return edited || input.readText() !== original ? "edited" : "current";
    },
  };
}

/** How long an automatic improvement may hold a send before the draft goes out as written. */
export const PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS = 30_000;

/**
 * Settles an Improve prompt run. "gone" means the run was dropped, so nothing may surface or send;
 * only "improved" replaces the draft, so a failure, a rejection, a timeout, or an edit made while
 * improving leaves the draft as it stands. `timeoutMs` bounds a run that holds a send.
 */
export async function settlePromptImprovement(input: {
  readonly watch: ReturnType<typeof watchPromptImprovement>;
  readonly response: Promise<{ readonly prompt: string } | { readonly failure: string }>;
  readonly timeoutMs?: number;
}): Promise<
  | { readonly _tag: "gone" | "edited" | "timedOut" }
  | { readonly _tag: "improved"; readonly prompt: string }
  | { readonly _tag: "failed"; readonly failure: string }
> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const response = input.response.catch((error: unknown) => ({
    failure: error instanceof Error ? error.message : String(error),
  }));
  const deadline = new Promise<null>((resolve) => {
    if (input.timeoutMs === undefined) return;
    // oxlint-disable-next-line effecttsgo/global-timers -- The composer awaits this outside an Effect runtime.
    timer = setTimeout(() => resolve(null), input.timeoutMs);
  });
  let settled: Awaited<typeof response> | null;
  let state: ReturnType<typeof input.watch.finish>;
  try {
    settled = await Promise.race([response, deadline, input.watch.gone]);
  } finally {
    clearTimeout(timer);
    state = input.watch.finish();
  }
  if (state === "gone") return { _tag: "gone" };
  if (settled === null) return { _tag: "timedOut" };
  if ("failure" in settled) return { _tag: "failed", failure: settled.failure };
  return state === "edited" ? { _tag: "edited" } : { _tag: "improved", prompt: settled.prompt };
}

/**
 * Whether a send would hand `text` to a command rather than the model. Provider adapters run any
 * leading `/name` they have registered (OpenCode's `/review.docs`), so every `/` word counts here.
 */
export const isPromptCommand = (text: string) => /^\/\S/.test(text.trim());

const isTextGenerationError = Schema.is(TextGenerationError);

/** The server's reason without the operation name a TextGenerationError message carries. */
export const promptImprovementFailureDetail = (error: unknown) =>
  isTextGenerationError(error) ? error.detail : null;
