import { describe, expect, it } from "vite-plus/test";

import { watchPromptImprovement } from "./promptImprovement.ts";

function makeDrafts(drafts: Record<string, string>) {
  const listeners = new Set<() => void>();
  return {
    shown: "a" as string | null,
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
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function improve(store: ReturnType<typeof makeDrafts>, response: Promise<string>) {
  const ownerKey = "a";
  const run = watchPromptImprovement({
    ownerKey,
    currentOwnerKey: () => store.shown,
    readText: () => store.read(ownerKey),
    subscribe: store.subscribe,
  });
  const improved = await response;
  const state = run.finish();
  if (state === "current") store.write(ownerKey, improved);
  return state;
}

describe("watchPromptImprovement", () => {
  it("applies a late rewrite to the draft that started it", async () => {
    const store = makeDrafts({ a: "fix it" });
    const response = deferred<string>();
    const pending = improve(store, response.promise);
    response.resolve("Fix the bug.");
    expect(await pending).toBe("current");
    expect(store.read("a")).toBe("Fix the bug.");
    expect(store.listenerCount()).toBe(0);
  });

  it("drops a late rewrite once the composer shows another draft with the same text", async () => {
    const store = makeDrafts({ a: "fix it", b: "fix it" });
    const response = deferred<string>();
    const pending = improve(store, response.promise);
    store.shown = "b";
    response.resolve("Fix the bug.");
    expect(await pending).toBe("gone");
    expect(store.read("a")).toBe("fix it");
    expect(store.read("b")).toBe("fix it");
  });

  it("drops a late rewrite after the composer unmounts", async () => {
    const store = makeDrafts({ a: "fix it" });
    const response = deferred<string>();
    const pending = improve(store, response.promise);
    store.shown = null;
    response.resolve("Fix the bug.");
    expect(await pending).toBe("gone");
    expect(store.read("a")).toBe("fix it");
  });

  it("drops a late rewrite after an edit, even one typed back to the original", async () => {
    const store = makeDrafts({ a: "fix it" });
    const response = deferred<string>();
    const pending = improve(store, response.promise);
    store.write("a", "fix it now");
    store.write("a", "fix it");
    response.resolve("Fix the bug.");
    expect(await pending).toBe("edited");
    expect(store.read("a")).toBe("fix it");
  });
});
