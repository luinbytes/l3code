import type { EnvironmentId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { PenLineIcon } from "lucide-react";
import { useState } from "react";

import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

/**
 * Rewrites the draft's text with the prompt improvement model; attachments stay as they are.
 * Inline chips travel as their Markdown links, which the server requires the model to keep.
 */
export function ComposerImprovePromptButton(props: {
  environmentId: EnvironmentId;
  disabled: boolean;
  readPrompt: () => string;
  /** Returns false when the draft changed while the model ran, so the rewrite is dropped. */
  onImproved: (original: string, improved: string) => boolean;
}) {
  const gt = useGT();
  const canImprove = useAtomValue(
    serverEnvironment.improvePrompt.permissionAtom(props.environmentId),
  );
  const improve = useAtomCommand(serverEnvironment.improvePrompt, { reportFailure: false });
  const [running, setRunning] = useState(false);
  const label = gt`Improve prompt`;
  const run = async () => {
    const original = props.readPrompt();
    if (running || original.trim().length === 0) return;
    setRunning(true);
    const result = await improve({
      environmentId: props.environmentId,
      input: { prompt: original },
    });
    setRunning(false);
    if (AsyncResult.isSuccess(result)) {
      if (!props.onImproved(original, result.value.prompt)) {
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
      description: formatEnvironmentQueryError(result.cause),
    });
  };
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
