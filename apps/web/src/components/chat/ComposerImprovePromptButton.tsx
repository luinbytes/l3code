import type { EnvironmentId } from "@l3tools/contracts";
import {
  isPromptCommand,
  PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS,
  promptImprovementFailureDetail,
  settlePromptImprovement,
  watchPromptImprovement,
} from "@l3tools/client-runtime/prompt-improvement";
import { useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { PenLineIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import {
  type ComposerThreadTarget,
  readComposerDraftPrompt,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useServerConfigs } from "~/state/entities";
import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

/**
 * Improve prompt runs for one composer, kept out of the button because the button unmounts when the
 * footer collapses. Changing `ownerKey` (another draft, a question, an approval) drops a run and
 * its send.
 * Inline chips travel as their Markdown links, which the server requires the model to keep.
 */
export function useComposerPromptImprovement(props: {
  environmentId: EnvironmentId;
  draftTarget: ComposerThreadTarget;
  ownerKey: string;
  /** Returns false when the composer no longer shows `original`, so the rewrite is dropped. */
  onImproved: (original: string, improved: string) => boolean;
}) {
  const gt = useGT();
  const activeRun = useRef<{
    readonly ownerKey: string;
    /** A send waits on this run; a manual (pencil) run only rewrites the draft. */
    readonly forSend: boolean;
    readonly watch: ReturnType<typeof watchPromptImprovement>;
  } | null>(null);
  const [running, setRunning] = useState<"manual" | "send" | null>(null);
  // oxlint-disable-next-line l3code/no-unreasoned-state-sync -- a late result must not touch another draft or an unmounted composer
  useLayoutEffect(() => {
    const ownerKey = props.ownerKey;
    return () => {
      if (activeRun.current?.ownerKey !== ownerKey) return;
      activeRun.current.watch.dispose();
      activeRun.current = null;
      setRunning(null);
    };
  }, [props.ownerKey]);
  const canImprove = useAtomValue(
    serverEnvironment.improvePrompt.permissionAtom(props.environmentId),
  );
  const supported =
    useServerConfigs().get(props.environmentId)?.environment.capabilities.promptImprovement ===
    true;
  const improve = useAtomCommand(serverEnvironment.improvePrompt, { reportFailure: false });
  const run = async (forSend: boolean) => {
    const draftTarget = props.draftTarget;
    const readText = () => readComposerDraftPrompt(draftTarget) ?? "";
    if (readText().trim().length === 0) return null;
    const watch = watchPromptImprovement({ readText, subscribe: useComposerDraftStore.subscribe });
    const runEntry = { ownerKey: props.ownerKey, forSend, watch };
    activeRun.current = runEntry;
    setRunning(forSend ? "send" : "manual");
    const outcome = await settlePromptImprovement({
      watch,
      response: improve({
        environmentId: props.environmentId,
        input: { prompt: watch.original },
      }).then((result) =>
        AsyncResult.isSuccess(result)
          ? { prompt: result.value.prompt }
          : {
              failure:
                promptImprovementFailureDetail(Cause.squash(result.cause)) ??
                formatEnvironmentQueryError(result.cause),
            },
      ),
      ...(forSend ? { timeoutMs: PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS } : {}),
    }).finally(() => {
      if (activeRun.current !== runEntry) return;
      activeRun.current = null;
      setRunning(null);
    });
    return { original: watch.original, outcome };
  };
  /** Drops a manual run so its late result is ignored; a run a send waits on keeps going. */
  const dropManualRun = useStableCallback(() => {
    if (activeRun.current?.forSend !== false) return;
    activeRun.current.watch.dispose();
    activeRun.current = null;
    setRunning(null);
  });
  const improveNow = async () => {
    if (activeRun.current !== null) return;
    const settled = await run(false);
    if (!settled) return;
    const { original, outcome } = settled;
    if (outcome._tag === "gone" || outcome._tag === "timedOut") return;
    if (outcome._tag === "failed") {
      toastManager.add({
        type: "error",
        title: gt`Could not improve prompt`,
        description: outcome.failure,
      });
      return;
    }
    if (outcome._tag !== "improved" || !props.onImproved(original, outcome.prompt)) {
      toastManager.add({
        type: "info",
        title: gt`Draft changed while improving`,
        description: gt`Your edits were kept. Improve the prompt again to use them.`,
      });
    }
  };
  /** Improves the draft for a send waiting on it; "cancel" means send nothing. */
  const improveBeforeSend = async (): Promise<"send" | "cancel"> => {
    // A second Send while improving must not send the draft twice.
    if (activeRun.current?.forSend) return "cancel";
    // Send supersedes a manual run, which may never finish.
    dropManualRun();
    const settled = await run(true);
    if (!settled) return "send";
    const { original, outcome } = settled;
    if (outcome._tag === "gone") return "cancel";
    // A rewrite that reads as a command would run it instead of sending the message.
    if (outcome._tag === "improved" && !isPromptCommand(outcome.prompt)) {
      props.onImproved(original, outcome.prompt);
    }
    if (outcome._tag === "failed" || outcome._tag === "timedOut") {
      toastManager.add({
        type: "info",
        title: gt`Could not improve prompt`,
        description:
          outcome._tag === "failed"
            ? gt`${{ reason: outcome.failure }} Sending your message as written.`
            : gt`The prompt improver took too long. Sending your message as written.`,
      });
    }
    return "send";
  };
  return {
    supported,
    /** Whether this environment improves prompts for this user; otherwise a send goes as written. */
    available: supported && canImprove,
    canImprove,
    running: running !== null,
    /** Only a run a send waits on holds Send busy. */
    holdsSend: running === "send",
    dropManualRun,
    improveNow,
    improveBeforeSend,
  };
}

export function ComposerImprovePromptButton(props: {
  improvement: ReturnType<typeof useComposerPromptImprovement>;
  disabled: boolean;
}) {
  const gt = useGT();
  const { improvement } = props;
  const { dropManualRun } = improvement;
  // oxlint-disable-next-line l3code/no-unreasoned-state-sync -- a manual run ends with its button (footer collapse, dictation start); a send's run outlives it
  useLayoutEffect(() => dropManualRun, [dropManualRun]);
  const label = gt`Improve prompt`;
  if (!improvement.supported) return null;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          aria-busy={improvement.running}
          disabled={props.disabled || improvement.running || !improvement.canImprove}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => void improvement.improveNow()}
          className="shrink-0"
        >
          {improvement.running ? <Spinner aria-hidden /> : <PenLineIcon />}
        </Button>
      }
    />
  );
}
