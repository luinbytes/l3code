import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@l3tools/client-runtime/environment";
import { TextGenerationError, ThreadId, WS_METHODS } from "@l3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@l3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import { useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  answerRpc,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

// A browser cannot record here, so a test switches dictation on at the hook's boundary: while on,
// a send queues behind it, and the test plays the transcript and the queued submit.
const dictation = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let active = false;
  return {
    queued: null as ((text: string) => void) | null,
    isActive: () => active,
    setActive: (next: boolean) => {
      active = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});
vi.mock(import("~/speech/useEnvironmentSpeechInput"), async (original) => {
  const [actual, { useSyncExternalStore }] = await Promise.all([original(), import("react")]);
  return {
    ...actual,
    useEnvironmentSpeechInput: (input) => {
      const real = actual.useEnvironmentSpeechInput(input);
      const active = useSyncExternalStore(dictation.subscribe, dictation.isActive);
      if (!active) return real;
      return {
        ...real,
        blocksSubmission: true,
        submitAfterDictation: (submit: (text: string) => void) => {
          dictation.queued = submit;
        },
      };
    },
  };
});

// One input event, where typing a key at a time takes seconds on a loaded CI runner.
const insertText = (text: string) => cdp().send("Input.insertText", { text });

/** Holds every server.improvePrompt call until the test answers it, until disposed. */
function holdImprovePrompt() {
  const calls: string[] = [];
  let answer: (result: Effect.Effect<{ prompt: string }, TextGenerationError>) => void = () => {};
  const held = new Promise<Effect.Effect<{ prompt: string }, TextGenerationError>>((resolve) => {
    answer = resolve;
  });
  const rpc = answerRpc(WS_METHODS.serverImprovePrompt, (input: { readonly prompt: string }) => {
    calls.push(input.prompt);
    return Effect.promise(() => held).pipe(Effect.flatten);
  });
  return {
    calls,
    resolve: (prompt: string) => answer(Effect.succeed({ prompt })),
    fail: (detail: string) =>
      answer(Effect.fail(new TextGenerationError({ operation: "improvePrompt", detail }))),
    [Symbol.dispose]: () => rpc[Symbol.dispose](),
  };
}

const sentTexts = () =>
  dispatchedCommands().flatMap((command) =>
    command.type === "message.dispatch" ? [command.text] : [],
  );

async function openThread(threadId: string, autoImprovePromptOnSend: boolean) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    autoImprovePromptOnSend,
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${threadId}`] }),
  );
  await router.load();
  const app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Answer 0 for ${threadId}.`)).toBeVisible();
  return app;
}

const installImprovingEnvironment = (threadId: string) =>
  installFakeEnvironment([threadWithHistory(threadId, 1)], {
    acceptCommands: true,
    capabilities: { promptImprovement: true },
  });

it.each(["Send button", "Enter"] as const)(
  "with auto-improve on, %s holds the send while improving and sends the rewrite once",
  async (how) => {
    const threadId = `auto-improve-${how === "Enter" ? "enter" : "click"}`;
    using _environment = installImprovingEnvironment(threadId);
    using improve = holdImprovePrompt();
    await using _app = await openThread(threadId, true);
    const editor = page.getByTestId("composer-editor");
    await userEvent.click(editor);
    await insertText("fix the bug");
    await expect.element(editor).toHaveTextContent("fix the bug");

    if (how === "Enter") await userEvent.keyboard("{Enter}");
    else await page.getByRole("button", { name: "Submit message" }).click();

    await vi.waitFor(() => expect(improve.calls).toEqual(["fix the bug"]));
    const busy = page.getByRole("button", { name: "Improving prompt…" });
    await expect.element(busy).toBeDisabled();
    await expect.element(busy).toHaveAttribute("aria-busy", "true");
    expect(sentTexts()).toEqual([]);

    improve.resolve("Fix the null check in parser.ts.");
    await vi.waitFor(() => expect(sentTexts()).toEqual(["Fix the null check in parser.ts."]));
    await expect.element(editor).toHaveTextContent("");
    expect(improve.calls).toEqual(["fix the bug"]);
  },
);

it("with auto-improve off, a send goes out as written without asking the improver", async () => {
  const threadId = "auto-improve-off";
  using _environment = installImprovingEnvironment(threadId);
  using improve = holdImprovePrompt();
  await using _app = await openThread(threadId, false);
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await insertText("fix the bug");
  await expect.element(editor).toHaveTextContent("fix the bug");
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => expect(sentTexts()).toEqual(["fix the bug"]));
  expect(improve.calls).toEqual([]);
});

it("a failed improvement sends the message as written and says so", async () => {
  const threadId = "auto-improve-failed";
  using _environment = installImprovingEnvironment(threadId);
  using improve = holdImprovePrompt();
  await using _app = await openThread(threadId, true);
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await insertText("fix the bug");
  await expect.element(editor).toHaveTextContent("fix the bug");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(improve.calls).toEqual(["fix the bug"]));

  improve.fail("model offline");
  await expect.element(page.getByText("Could not improve prompt")).toBeVisible();
  await expect
    .element(page.getByText("model offline Sending your message as written."))
    .toBeVisible();
  await vi.waitFor(() => expect(sentTexts()).toEqual(["fix the bug"]));
});

it("an edit made while improving is sent instead of the rewrite", async () => {
  const threadId = "auto-improve-edited";
  using _environment = installImprovingEnvironment(threadId);
  using improve = holdImprovePrompt();
  await using _app = await openThread(threadId, true);
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await insertText("fix the bug");
  await expect.element(editor).toHaveTextContent("fix the bug");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(improve.calls).toEqual(["fix the bug"]));

  await insertText(" in parser.ts");
  await expect.element(editor).toHaveTextContent("fix the bug in parser.ts");
  improve.resolve("Fix the null check in parser.ts.");

  await vi.waitFor(() => expect(sentTexts()).toEqual(["fix the bug in parser.ts"]));
  expect(improve.calls).toEqual(["fix the bug"]);
});

it("clearing the draft while improving releases Send and discards the late rewrite", async () => {
  const threadId = "auto-improve-cleared";
  using _environment = installImprovingEnvironment(threadId);
  using first = holdImprovePrompt();
  await using _app = await openThread(threadId, true);
  const editor = page.getByTestId("composer-editor");
  const busy = page.getByRole("button", { name: "Improving prompt…" });
  await userEvent.click(editor);
  await insertText("fix the bug");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(first.calls).toEqual(["fix the bug"]));
  await expect.element(busy).toBeDisabled();

  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
  await vi.waitFor(() => expect(editor.element().textContent).toBe(""));
  await expect.element(busy).not.toBeInTheDocument();

  using replacement = holdImprovePrompt();
  await insertText("add tests");
  await expect.element(page.getByRole("button", { name: "Submit message" })).toBeEnabled();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(replacement.calls).toEqual(["add tests"]));

  await act(() => first.resolve("Fix the null check in parser.ts."));
  await expect.element(editor).toHaveTextContent("add tests");
  await expect.element(busy).toBeDisabled();
  expect(sentTexts()).toEqual([]);

  replacement.resolve("Add tests for the parser.");
  await vi.waitFor(() => expect(sentTexts()).toEqual(["Add tests for the parser."]));
});

it("the collapsed phone composer's Send improves the draft and sends the rewrite once", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const threadId = "auto-improve-collapsed";
  using _environment = installImprovingEnvironment(threadId);
  using improve = holdImprovePrompt();
  await page.viewport(390, 844);
  await using _app = await openThread(threadId, true);
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await insertText("fix the bug");
  await expect.element(editor).toHaveTextContent("fix the bug");
  // Leaving the editor collapses the phone composer to its one-line row.
  (editor.element() as HTMLElement).blur();
  await expect
    .element(page.getByRole("button", { name: "Expand composer" }))
    .toHaveTextContent("fix the bug");

  await page.getByRole("button", { name: "Send message" }).click();
  await vi.waitFor(() => expect(improve.calls).toEqual(["fix the bug"]));
  await expect.element(page.getByRole("button", { name: "Improving prompt…" })).toBeDisabled();
  expect(sentTexts()).toEqual([]);

  improve.resolve("Fix the null check in parser.ts.");
  await vi.waitFor(() => expect(sentTexts()).toEqual(["Fix the null check in parser.ts."]));
  expect(improve.calls).toEqual(["fix the bug"]);
});

it("a slash command is sent as written without asking the improver", async () => {
  const threadId = "auto-improve-command";
  using _environment = installImprovingEnvironment(threadId);
  using improve = holdImprovePrompt();
  await using _app = await openThread(threadId, true);
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await insertText("/review.docs check the docs");
  await expect.element(editor).toHaveTextContent("/review.docs check the docs");
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => expect(sentTexts()).toEqual(["/review.docs check the docs"]));
  expect(improve.calls).toEqual([]);
});

it("a send pressed while dictating improves the transcript once dictation ends", async () => {
  await using _dictation = {
    [Symbol.asyncDispose]: async () => {
      dictation.setActive(false);
      dictation.queued = null;
    },
  };
  const threadId = "auto-improve-dictation";
  using _environment = installImprovingEnvironment(threadId);
  using improve = holdImprovePrompt();
  await using _app = await openThread(threadId, true);
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await insertText("fix the");
  await expect.element(editor).toHaveTextContent("fix the");

  dictation.setActive(true);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(dictation.queued).not.toBeNull());
  expect(improve.calls).toEqual([]);

  // Dictation commits its transcript to the draft, ends, then runs the queued send.
  useComposerDraftStore
    .getState()
    .setPrompt(scopeThreadRef(ENVIRONMENT_ID, ThreadId.make(threadId)), "fix the parser bug");
  await expect.element(editor).toHaveTextContent("fix the parser bug");
  dictation.setActive(false);
  dictation.queued!("fix the parser bug");

  await vi.waitFor(() => expect(improve.calls).toEqual(["fix the parser bug"]));
  improve.resolve("Fix the parser bug.");
  await vi.waitFor(() => expect(sentTexts()).toEqual(["Fix the parser bug."]));
  expect(improve.calls).toEqual(["fix the parser bug"]);
});
