import { expect, it } from "vite-plus/test";

import {
  compactionBlocksSteering,
  composerDispatchChoice,
  composerRunsDraftLocally,
  resolveComposerDispatchMode,
} from "./composerDispatch.ts";

it("blocks steering for explicit compaction, and for automatic compaction unless the provider takes steers then", () => {
  const during = (
    text: string | undefined,
    attachments: ReadonlyArray<unknown> = [],
    steersDuringCompaction = true,
  ) =>
    compactionBlocksSteering({
      compactCommandIsActive: false,
      compactionRunning: true,
      steersDuringCompaction,
      run: { userMessageId: "user" },
      messages: [
        ...(text === undefined ? [] : [{ id: "user", text, attachments }]),
        { id: "later", text: "/compact" },
      ],
    });

  for (const text of ["/compact", "  /COMPACT  ", "/compact keep the debugging notes"]) {
    expect(during(text)).toBe(true);
  }
  for (const text of ["Read the code", "/compactify", "please /compact", undefined]) {
    expect(during(text)).toBe(false);
  }
  expect(during("/compact", [{}])).toBe(false);
  expect(during("Read the code", [], false)).toBe(true);

  expect(
    compactionBlocksSteering({
      compactCommandIsActive: true,
      compactionRunning: false,
      steersDuringCompaction: true,
      run: undefined,
      messages: undefined,
    }),
  ).toBe(true);
  expect(
    compactionBlocksSteering({
      compactCommandIsActive: false,
      compactionRunning: false,
      steersDuringCompaction: false,
      run: { userMessageId: "user" },
      messages: [{ id: "user", text: "/compact" }],
    }),
  ).toBe(false);
});

it("treats only the commands the composer runs itself as local", () => {
  const none = {
    holdsOnlyText: true,
    sideChat: false,
    usageLimits: false,
    codexFeedback: false,
    freshSession: false,
  };
  const all = {
    ...none,
    sideChat: true,
    usageLimits: true,
    codexFeedback: true,
    freshSession: true,
  };
  for (const text of ["/btw why?", "/usage-limits", "/feedback slow", "/clear"]) {
    expect(composerRunsDraftLocally({ ...all, text })).toBe(true);
    expect(composerRunsDraftLocally({ ...none, text })).toBe(false);
  }
  expect(composerRunsDraftLocally({ ...all, text: "fix the bug" })).toBe(false);
  expect(composerRunsDraftLocally({ ...all, holdsOnlyText: false, text: "/clear" })).toBe(false);
  expect(composerRunsDraftLocally({ ...all, holdsOnlyText: false, text: "/side why?" })).toBe(true);
});

it("keeps only the user's dispatch choice for a send that waits, not the turn phase", () => {
  const resolveWhile =
    (running: boolean, activeTurnDefault: "queue" | "steer" = "steer") =>
    (alternateModifier: boolean) =>
      resolveComposerDispatchMode({
        running,
        alternateModifier,
        activeTurnDefault,
        canSteer: true,
      });
  const plain = { explicitMode: undefined, alternateModifier: false };
  expect(composerDispatchChoice(undefined, resolveWhile(true))).toEqual(plain);
  expect(composerDispatchChoice("auto", resolveWhile(false))).toEqual(plain);
  expect(composerDispatchChoice("queue", resolveWhile(true, "queue"))).toEqual(plain);
  expect(composerDispatchChoice("queue", resolveWhile(true, "steer"))).toEqual({
    explicitMode: undefined,
    alternateModifier: true,
  });
  expect(composerDispatchChoice("restart", resolveWhile(true))).toEqual({
    explicitMode: "restart",
    alternateModifier: false,
  });
});
