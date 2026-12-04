import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { m } from "../../i18n/messages";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { getComposerDraftSnapshot, setComposerDraftText } from "../../state/use-composer-drafts";
import { VoiceActionButton } from "../voice-input/ComposerDictationControl";

/** Rewrites the draft's text with the prompt improvement model; attachments stay as they are. */
export function ComposerImprovePromptButton(props: {
  readonly size?: "regular" | "large";
  readonly environmentId: EnvironmentId;
  readonly draftKey: string;
  readonly disabled: boolean;
  readonly onReplaced: (text: string) => void;
}) {
  const gt = useGT();
  const improve = useAtomCommand(serverEnvironment.improvePrompt, { reportFailure: false });
  const [running, setRunning] = useState(false);
  const run = async () => {
    const original = getComposerDraftSnapshot(props.draftKey).text;
    if (running || original.trim().length === 0) return;
    setRunning(true);
    const result = await improve({
      environmentId: props.environmentId,
      input: { prompt: original },
    });
    setRunning(false);
    if (AsyncResult.isFailure(result)) {
      const cause = squashAtomCommandFailure(result);
      Dialog.alert(
        gt`Could not improve prompt`,
        cause instanceof Error ? (errorDisplayMessage(cause, m) ?? cause.message) : gt`Try again.`,
      );
      return;
    }
    // Typing while the model ran wins; the rewrite would discard those edits.
    if (getComposerDraftSnapshot(props.draftKey).text !== original) {
      Dialog.alert(
        gt`Draft changed while improving`,
        gt`Your edits were kept. Improve the prompt again to use them.`,
      );
      return;
    }
    setComposerDraftText(props.draftKey, result.value.prompt);
    props.onReplaced(result.value.prompt);
  };
  return (
    <VoiceActionButton
      size={props.size}
      accessibilityLabel={gt`Improve prompt`}
      icon="pencil"
      loading={running}
      disabled={props.disabled || running}
      onPress={() => void run()}
    />
  );
}
