import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { TextGenerationError } from "@l3tools/contracts";

import {
  isPromptCommand,
  promptImprovementFailureDetail,
  settlePromptImprovement,
  watchPromptImprovement,
} from "./promptImprovement.ts";

function makeDrafts(drafts: Record<string, string>) {
  const listeners = new Set<() => void>();
  return {
    read: (key: string) => drafts[key] ?? "",
    write: (key: string, text: string) => {
      drafts[key] = text;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    listenerCount: () => listeners.size,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function improve(store: ReturnType<typeof makeDrafts>, response: Promise<string>) {
  const run = watchPromptImprovement({
    readText: () => store.read("a"),
    subscribe: store.subscribe,
  });
  const settled = response.then((improved) => {
    const state = run.finish();
    if (state === "current") store.write("a", improved);
    return state;
  });
  return { run, settled };
}

describe("watchPromptImprovement", () => {
  it("applies a late rewrite to the draft that started it", async () => {
    const store = makeDrafts({ a: "fix it" });
    const response = deferred<string>();
    const { settled } = improve(store, response.promise);
    response.resolve("Fix the bug.");
    expect(await settled).toBe("current");
    expect(store.read("a")).toBe("Fix the bug.");
    expect(store.listenerCount()).toBe(0);
  });

  it("drops a late rewrite and stops listening once disposed by a blur, unmount, or draft switch", async () => {
    const store = makeDrafts({ a: "fix it" });
    const response = deferred<string>();
    const { run, settled } = improve(store, response.promise);
    expect(store.listenerCount()).toBe(1);
    run.dispose();
    expect(store.listenerCount()).toBe(0);
    response.resolve("Fix the bug.");
    expect(await settled).toBe("gone");
    expect(store.read("a")).toBe("fix it");
  });

  it("drops a late rewrite after an edit, even one typed back to the original", async () => {
    const store = makeDrafts({ a: "fix it" });
    const response = deferred<string>();
    const { settled } = improve(store, response.promise);
    store.write("a", "fix it now");
    store.write("a", "fix it");
    response.resolve("Fix the bug.");
    expect(await settled).toBe("edited");
    expect(store.read("a")).toBe("fix it");
  });

  it("drops a run whose draft was stashed or sent, even once the next message is typed", async () => {
    const store = makeDrafts({ a: "fix it" });
    const response = deferred<string>();
    const { settled } = improve(store, response.promise);
    store.write("a", "");
    store.write("a", "add tests");
    response.resolve("Fix the bug.");
    expect(await settled).toBe("gone");
    expect(store.read("a")).toBe("add tests");
    expect(store.listenerCount()).toBe(0);
  });
});

describe("settlePromptImprovement", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function improveForSend(store: ReturnType<typeof makeDrafts>) {
    const response = deferred<{ prompt: string } | { failure: string }>();
    const watch = watchPromptImprovement({
      readText: () => store.read("a"),
      subscribe: store.subscribe,
    });
    const settled = settlePromptImprovement({
      watch,
      response: response.promise,
      timeoutMs: 30_000,
    });
    return { watch, response, settled };
  }

  it("sends the rewrite when the draft is unchanged", async () => {
    const store = makeDrafts({ a: "fix it" });
    const { response, settled } = improveForSend(store);
    response.resolve({ prompt: "Fix the bug." });
    expect(await settled).toEqual({ _tag: "improved", prompt: "Fix the bug." });
    expect(store.listenerCount()).toBe(0);
  });

  it("sends the draft as written when improving fails", async () => {
    const store = makeDrafts({ a: "fix it" });
    const { response, settled } = improveForSend(store);
    response.resolve({ failure: "model unavailable" });
    expect(await settled).toEqual({ _tag: "failed", failure: "model unavailable" });
  });

  it("sends the draft as written when the improve request rejects", async () => {
    vi.useFakeTimers();
    const store = makeDrafts({ a: "fix it" });
    const { response, settled } = improveForSend(store);
    response.reject(new Error("socket closed"));
    expect(await settled).toEqual({ _tag: "failed", failure: "socket closed" });
    expect(store.listenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends the edited draft instead of a rewrite of the old one", async () => {
    const store = makeDrafts({ a: "fix it" });
    const { response, settled } = improveForSend(store);
    store.write("a", "fix it in auth.ts");
    response.resolve({ prompt: "Fix the bug." });
    expect(await settled).toEqual({ _tag: "edited" });
  });

  it("sends the draft as written when the improver hangs, and ignores its late reply", async () => {
    vi.useFakeTimers();
    const store = makeDrafts({ a: "fix it" });
    const { response, settled } = improveForSend(store);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await settled).toEqual({ _tag: "timedOut" });
    expect(store.listenerCount()).toBe(0);
    response.resolve({ prompt: "Fix the bug." });
  });

  it.each(["cleared", "disposed"] as const)(
    "settles a %s draft as gone while the response is pending",
    async (how) => {
      vi.useFakeTimers();
      const store = makeDrafts({ a: "fix it" });
      const { watch, settled } = improveForSend(store);

      if (how === "cleared") store.write("a", "");
      else watch.dispose();

      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(await settled).toEqual({ _tag: "gone" });
      expect(store.listenerCount()).toBe(0);
    },
  );
});

describe("isPromptCommand", () => {
  it("counts every leading slash word a provider could run, dotted names included", () => {
    expect(isPromptCommand("/review.docs src")).toBe(true);
    expect(isPromptCommand("  /clear")).toBe(true);
    expect(isPromptCommand("Review the docs in /src")).toBe(false);
    expect(isPromptCommand("/ alone")).toBe(false);
  });
});

describe("promptImprovementFailureDetail", () => {
  it("shows the server's reason without the operation name", () => {
    const error = new TextGenerationError({
      operation: "generateImprovedPrompt",
      detail: "Muse Code cannot run with its tools turned off.",
    });
    expect(promptImprovementFailureDetail(error)).toBe(
      "Muse Code cannot run with its tools turned off.",
    );
    expect(promptImprovementFailureDetail(new Error("boom"))).toBeNull();
  });
});
