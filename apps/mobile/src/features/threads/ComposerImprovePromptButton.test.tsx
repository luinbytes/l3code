import {
  NavigationContext,
  type NavigationProp,
  type ParamListBase,
} from "@react-navigation/native";
import { EnvironmentId, TextGenerationError } from "@l3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { act, createRef, useImperativeHandle, type Ref } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  alerts: [] as Array<string>,
  draftText: "fix it",
  respond: (_result: unknown) => {},
}));

vi.mock("@react-navigation/native", async () => {
  const { createRequire } = await import("node:module");
  const { realpathSync } = await import("node:fs");
  const require = createRequire(import.meta.url);
  const nativeRequire = createRequire(
    realpathSync(require.resolve("@react-navigation/native/package.json")),
  );
  // Use the shipped focus hook without importing the React Native view layer.
  const { NavigationContext, useFocusEffect }: typeof import("@react-navigation/native") =
    nativeRequire("@react-navigation/core");
  return { NavigationContext, useFocusEffect };
});
vi.mock("gt-react-native", () => ({
  useGT: () => () => "text",
}));
vi.mock("../../components/ui/Dialog", () => ({
  alert: (_title: string, message: string) => state.alerts.push(message),
}));
vi.mock("../../i18n/messages", () => ({ m: () => "" }));
vi.mock("../../state/entities", () => ({
  useEnvironmentServerConfig: () => ({
    environment: { capabilities: { promptImprovement: true } },
  }),
}));
vi.mock("../../state/server", () => ({ serverEnvironment: { improvePrompt: {} } }));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => () =>
    new Promise((resolve) => {
      state.respond = resolve;
    }),
}));
vi.mock("../../state/atom-registry", () => ({
  appAtomRegistry: {
    subscribe: (_atom: unknown, listener: () => void) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
  },
}));
vi.mock("../../state/use-composer-drafts", () => ({
  composerDraftsAtom: {},
  getComposerDraftSnapshot: () => ({ text: state.draftText }),
  setComposerDraftText: (_key: string, text: string) => {
    state.draftText = text;
    for (const listener of state.listeners) listener();
  },
}));
vi.mock("../voice-input/ComposerDictationControl", () => ({
  VoiceActionButton: (props: { onPress: () => void }) => (
    <button type="button" onClick={props.onPress} />
  ),
}));

import {
  ComposerImprovePromptButton,
  useComposerPromptImprovement,
} from "./ComposerImprovePromptButton";

type Improvement = ReturnType<typeof useComposerPromptImprovement>;
const handle = createRef<Improvement>();

function Composer(props: { readonly ref: Ref<Improvement>; readonly ownerKey: string }) {
  const improvement = useComposerPromptImprovement({
    environmentId: EnvironmentId.make("mac"),
    draftKey: "thread-a",
    ownerKey: props.ownerKey,
    onReplaced: () => {},
  });
  useImperativeHandle(props.ref, () => improvement);
  return <ComposerImprovePromptButton improvement={improvement} disabled={false} />;
}

function setup() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  state.listeners.clear();
  state.alerts = [];
  state.draftText = "fix it";
  const blurListeners = new Set<() => void>();
  const navigation = {
    isFocused: () => true,
    addListener: (event: string, listener: () => void) => {
      if (event !== "blur") return () => {};
      blurListeners.add(listener);
      return () => blurListeners.delete(listener);
    },
  } as unknown as NavigationProp<ParamListBase>;
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = (ownerKey: string) =>
    act(() =>
      root.render(
        <NavigationContext.Provider value={navigation}>
          <Composer ref={handle} ownerKey={ownerKey} />
        </NavigationContext.Provider>,
      ),
    );
  render("thread-a:draft");
  return {
    render,
    press: () => act(() => container.querySelector("button")!.click()),
    blur: () =>
      act(() => {
        for (const listener of blurListeners) listener();
      }),
    succeed: (prompt: string) =>
      act(async () => {
        state.respond(AsyncResult.success({ prompt }));
      }),
    fail: () =>
      act(async () => {
        state.respond(
          AsyncResult.failure(
            Cause.fail(
              new TextGenerationError({ operation: "generateImprovedPrompt", detail: "No model." }),
            ),
          ),
        );
      }),
    [Symbol.dispose]() {
      act(() => root.unmount());
    },
  };
}

it("alerts about a failed rewrite while its thread is on screen", async () => {
  using screen = setup();
  screen.press();
  expect(state.listeners.size).toBe(1);
  await screen.fail();
  expect(state.alerts).toEqual(["No model."]);
  expect(state.listeners.size).toBe(0);
});

it("drops a failed rewrite after another thread is pushed over this one", async () => {
  using screen = setup();
  screen.press();
  screen.blur();
  expect(state.listeners.size).toBe(0);
  await screen.fail();
  expect(state.alerts).toEqual([]);
});

it("holds a send until the rewrite lands, then releases it once with the improved draft", async () => {
  using screen = setup();
  let send: Promise<"send" | "cancel"> | undefined;
  act(() => {
    send = handle.current!.improveBeforeSend();
  });
  expect(handle.current!.holdsSend).toBe(true);
  // A second Send while improving must not send the draft twice.
  await expect(handle.current!.improveBeforeSend()).resolves.toBe("cancel");
  await screen.succeed("Fix the failing auth test.");
  await expect(send).resolves.toBe("send");
  expect(state.draftText).toBe("Fix the failing auth test.");
  expect(handle.current!.holdsSend).toBe(false);
});

it("sends nothing when the draft is emptied while improving", async () => {
  using screen = setup();
  let send: Promise<"send" | "cancel"> | undefined;
  act(() => {
    send = handle.current!.improveBeforeSend();
  });
  act(() => {
    state.draftText = "";
    for (const listener of state.listeners) listener();
  });
  await expect(send).resolves.toBe("cancel");
  await screen.succeed("Fix it.");
  expect(state.draftText).toBe("");
});

it("voids a claimed send once the screen blurs or the composer changes owner", () => {
  using screen = setup();
  const beforeQuestion = handle.current!.claimSend();
  expect(handle.current!.ownsSend(beforeQuestion)).toBe(true);
  // A question hides the composer while it stays mounted.
  screen.render("thread-a:hidden");
  expect(handle.current!.ownsSend(beforeQuestion)).toBe(false);
  const beforeBlur = handle.current!.claimSend();
  screen.blur();
  expect(handle.current!.ownsSend(beforeBlur)).toBe(false);
});
