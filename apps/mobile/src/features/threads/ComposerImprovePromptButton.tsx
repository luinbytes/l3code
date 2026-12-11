import { errorDisplayMessage } from "@l3tools/client-runtime/errors";
import {
  isPromptCommand,
  PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS,
  promptImprovementFailureDetail,
  settlePromptImprovement,
  watchPromptImprovement,
} from "@l3tools/client-runtime/prompt-improvement";
import { squashAtomCommandFailure } from "@l3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@l3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { m } from "../../i18n/messages";
import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentServerConfig } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  composerDraftsAtom,
  getComposerDraftSnapshot,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { VoiceActionButton } from "../voice-input/ComposerDictationControl";

/**
 * Improve prompt runs for one composer, kept out of the button because the button unmounts while
 * the draft is empty. Changing `ownerKey` (another draft, an approval to answer) drops a run and
 * the send waiting on it. Only the draft's text is rewritten; attachments stay as they are.
 */
export function useComposerPromptImprovement(props: {
  readonly environmentId: EnvironmentId;
  readonly draftKey: string;
  readonly ownerKey: string;
  readonly onReplaced: (text: string) => void;
}) {
  const gt = useGT();
  const activeRun = useRef<{
    readonly ownerKey: string;
    /** A send waits on this run; a manual (pencil) run only rewrites the draft. */
    readonly forSend: boolean;
    readonly watch: ReturnType<typeof watchPromptImprovement>;
  } | null>(null);
  const [running, setRunning] = useState<"manual" | "send" | null>(null);
  /** Bumped whenever this owner loses the composer; a send claimed before then is void. */
  const ownership = useRef(0);
  // Pushing another thread keeps this composer mounted with the same draft, so a blur ends the
  // run too: a late alert or send would land on a screen the user has left.
  useFocusEffect(
    useCallback(() => {
      const ownerKey = props.ownerKey;
      return () => {
        ownership.current += 1;
        if (activeRun.current?.ownerKey !== ownerKey) return;
        activeRun.current.watch.dispose();
        activeRun.current = null;
        setRunning(null);
      };
    }, [props.ownerKey]),
  );
  const supported =
    useEnvironmentServerConfig(props.environmentId)?.environment.capabilities.promptImprovement ===
    true;
  const improve = useAtomCommand(serverEnvironment.improvePrompt, { reportFailure: false });
  const run = async (forSend: boolean) => {
    const draftKey = props.draftKey;
    const readText = () => getComposerDraftSnapshot(draftKey).text;
    if (readText().trim().length === 0) return null;
    const watch = watchPromptImprovement({
      readText,
      subscribe: (listener) => appAtomRegistry.subscribe(composerDraftsAtom, listener),
    });
    const runEntry = { ownerKey: props.ownerKey, forSend, watch };
    activeRun.current = runEntry;
    setRunning(forSend ? "send" : "manual");
    const outcome = await settlePromptImprovement({
      watch,
      response: improve({
        environmentId: props.environmentId,
        input: { prompt: watch.original },
      }).then((result) => {
        if (AsyncResult.isSuccess(result)) return { prompt: result.value.prompt };
        const cause = squashAtomCommandFailure(result);
        return {
          failure:
            promptImprovementFailureDetail(cause) ??
            (cause instanceof Error ? (errorDisplayMessage(cause, m) ?? cause.message) : ""),
        };
      }),
      ...(forSend ? { timeoutMs: PROMPT_IMPROVEMENT_SEND_TIMEOUT_MS } : {}),
    }).finally(() => {
      if (activeRun.current !== runEntry) return;
      activeRun.current = null;
      setRunning(null);
    });
    return { draftKey, outcome };
  };
  const replace = (draftKey: string, text: string) => {
    setComposerDraftText(draftKey, text);
    props.onReplaced(text);
  };
  /** Drops a manual run so its late result is ignored; a run a send waits on keeps going. */
  const dropManualRun = useCallback(() => {
    if (activeRun.current?.forSend !== false) return;
    activeRun.current.watch.dispose();
    activeRun.current = null;
    setRunning(null);
  }, []);
  const improveNow = async () => {
    if (activeRun.current !== null) return;
    const settled = await run(false);
    if (!settled) return;
    const { outcome } = settled;
    // Another draft or screen is showing, or none: an alert now would describe the wrong one.
    if (outcome._tag === "gone" || outcome._tag === "timedOut") return;
    if (outcome._tag === "failed") {
      Dialog.alert(gt`Could not improve prompt`, outcome.failure || gt`Try again.`);
      return;
    }
    // Typing while the model ran wins; the rewrite would discard those edits.
    if (outcome._tag !== "improved") {
      Dialog.alert(
        gt`Draft changed while improving`,
        gt`Your edits were kept. Improve the prompt again to use them.`,
      );
      return;
    }
    replace(settled.draftKey, outcome.prompt);
  };
  /** Improves the draft for a send waiting on it; "cancel" means send nothing. */
  const improveBeforeSend = async (): Promise<"send" | "cancel"> => {
    // A second Send while improving must not send the draft twice.
    if (activeRun.current?.forSend) return "cancel";
    // Send supersedes a manual run, which may never finish.
    dropManualRun();
    const settled = await run(true);
    if (!settled) return "send";
    const { outcome } = settled;
    if (outcome._tag === "gone") return "cancel";
    // A rewrite that reads as a command would run it instead of sending the message.
    if (outcome._tag === "improved" && !isPromptCommand(outcome.prompt)) {
      replace(settled.draftKey, outcome.prompt);
    }
    if (outcome._tag === "failed") {
      Dialog.alert(
        gt`Could not improve prompt`,
        outcome.failure
          ? gt`${{ reason: outcome.failure }} Sending your message as written.`
          : gt`Sending your message as written.`,
      );
    }
    if (outcome._tag === "timedOut") {
      Dialog.alert(
        gt`Could not improve prompt`,
        gt`The prompt improver took too long. Sending your message as written.`,
      );
    }
    return "send";
  };
  /** Taken at Send, before any wait, so a blur or owner change during that wait voids the send. */
  const claimSend = () => ({ ownerKey: props.ownerKey, ownership: ownership.current });
  const ownsSend = (claim: ReturnType<typeof claimSend>) =>
    claim.ownerKey === props.ownerKey && claim.ownership === ownership.current;
  return {
    supported,
    running: running !== null,
    /** Only a run a send waits on holds Send busy. */
    holdsSend: running === "send",
    dropManualRun,
    improveNow,
    improveBeforeSend,
    claimSend,
    ownsSend,
  };
}

export function ComposerImprovePromptButton(props: {
  readonly size?: "regular" | "large";
  readonly improvement: ReturnType<typeof useComposerPromptImprovement>;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const { improvement } = props;
  const { dropManualRun } = improvement;
  // oxlint-disable-next-line l3code/no-unreasoned-state-sync -- a manual run ends with its button (draft switch, dictation start); a send's run outlives it
  useLayoutEffect(() => dropManualRun, [dropManualRun]);
  if (!improvement.supported) return null;
  return (
    <VoiceActionButton
      size={props.size}
      accessibilityLabel={gt`Improve prompt`}
      icon="pencil"
      loading={improvement.running}
      disabled={props.disabled || improvement.running}
      onPress={() => void improvement.improveNow()}
    />
  );
}
