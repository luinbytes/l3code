import type { EnvironmentId } from "@l3tools/contracts";
import {
  PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS,
  promptImprovementFailureDetail,
  settlePromptImprovementForSend,
  watchPromptImprovement,
} from "@l3tools/client-runtime/prompt-improvement";
import { useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { PenLineIcon } from "lucide-react";
import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";

import {
  type ComposerThreadTarget,
  readComposerDraftPrompt,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { useServerConfigs } from "~/state/entities";
import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

export interface ComposerImprovePromptHandle {
  /** Improves the draft for a send waiting on it; "cancel" means send nothing. */
  improveBeforeSend: () => Promise<"send" | "cancel">;
}

/**
 * Rewrites the draft's text with the prompt improvement model; attachments stay as they are.
 * Inline chips travel as their Markdown links, which the server requires the model to keep.
 */
export function ComposerImprovePromptButton(props: {
  environmentId: EnvironmentId;
  disabled: boolean;
  draftTarget: ComposerThreadTarget;
  /** Returns false when the composer no longer shows `original`, so the rewrite is dropped. */
  onImproved: (original: string, improved: string) => boolean;
  ref?: Ref<ComposerImprovePromptHandle>;
}) {
  const gt = useGT();
  const activeRun = useRef<ReturnType<typeof watchPromptImprovement> | null>(null);
  const improvingForSend = useRef(false);
  // oxlint-disable-next-line l3code/no-unreasoned-state-sync -- the caller keys this by draft, so unmounting also covers showing another draft; a late result must not touch it
  useLayoutEffect(
    () => () => {
      activeRun.current?.dispose();
      activeRun.current = null;
    },
    [],
  );
  const canImprove = useAtomValue(
    serverEnvironment.improvePrompt.permissionAtom(props.environmentId),
  );
  const supported =
    useServerConfigs().get(props.environmentId)?.environment.capabilities.promptImprovement ===
    true;
  const improve = useAtomCommand(serverEnvironment.improvePrompt, { reportFailure: false });
  const [running, setRunning] = useState(false);
  const label = gt`Improve prompt`;
  const start = () => {
    const draftTarget = props.draftTarget;
    const readText = () => readComposerDraftPrompt(draftTarget) ?? "";
    if (activeRun.current !== null || readText().trim().length === 0) return null;
    const watch = watchPromptImprovement({ readText, subscribe: useComposerDraftStore.subscribe });
    activeRun.current = watch;
    setRunning(true);
    return {
      watch,
      response: improve({ environmentId: props.environmentId, input: { prompt: watch.original } }),
      done: () => {
        setRunning(false);
        if (activeRun.current === watch) activeRun.current = null;
      },
    };
  };
  const run = async () => {
    const started = start();
    if (!started) return;
    const { watch } = started;
    const result = await started.response;
    started.done();
    const state = watch.finish();
    if (state === "gone") return;
    if (AsyncResult.isSuccess(result)) {
      if (state === "edited" || !props.onImproved(watch.original, result.value.prompt)) {
        toastManager.add({
          type: "info",
          title: gt`Draft changed while improving`,
          description: gt`Your edits were kept. Improve the prompt again to use them.`,
        });
      }
      return;
    }
    toastManager.add({
      type: "error",
      title: gt`Could not improve prompt`,
      description:
        promptImprovementFailureDetail(Cause.squash(result.cause)) ??
        formatEnvironmentQueryError(result.cause),
    });
  };
  const improveBeforeSend = async (): Promise<"send" | "cancel"> => {
    if (improvingForSend.current) return "cancel";
    if (!supported || !canImprove || props.disabled) return "send";
    const started = start();
    if (!started) return "send";
    improvingForSend.current = true;
    const outcome = await settlePromptImprovementForSend({
      watch: started.watch,
      response: started.response.then((result) =>
        AsyncResult.isSuccess(result)
          ? { prompt: result.value.prompt }
          : {
              failure:
                promptImprovementFailureDetail(Cause.squash(result.cause)) ??
                formatEnvironmentQueryError(result.cause),
            },
      ),
      timeoutMs: PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS,
    });
    improvingForSend.current = false;
    started.done();
    if (outcome._tag === "gone") return "cancel";
    if (outcome._tag === "improved") props.onImproved(started.watch.original, outcome.prompt);
    if (outcome._tag === "failed" || outcome._tag === "timedOut") {
      toastManager.add({
        type: "info",
        title: gt`Sent without improving`,
        description:
          outcome._tag === "failed" ? outcome.failure : gt`The prompt improver took too long.`,
      });
    }
    return "send";
  };
  useImperativeHandle(props.ref, () => ({ improveBeforeSend }));
  if (!supported) return null;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          aria-busy={running}
          disabled={props.disabled || running || !canImprove}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => void run()}
          className="shrink-0"
        >
          {running ? <Spinner aria-hidden /> : <PenLineIcon />}
        </Button>
      }
    />
  );
}
