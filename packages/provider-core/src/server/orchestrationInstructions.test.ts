import { assert, describe, it } from "@effect/vitest";

import {
  L3_CODE_DEVICE_TOOL_INSTRUCTIONS,
  L3_CODE_ORCHESTRATION_INSTRUCTIONS,
  l3AcpPromptWithInstructions,
  l3OrchestrationPrompt,
  l3OrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";

describe("L3 device instructions", () => {
  it("reach OpenCode and Cursor only when the session holds device access", () => {
    assert.include(l3OrchestrationSystemPrompt(true, true), L3_CODE_DEVICE_TOOL_INSTRUCTIONS);
    assert.notInclude(l3OrchestrationSystemPrompt(true, false), "## L3 Code devices");
    assert.isUndefined(l3OrchestrationSystemPrompt(false, true));

    const firstRun = (hasDeviceTools: boolean) =>
      l3OrchestrationPrompt({
        prompt: "Check the login screen.",
        hasL3Mcp: true,
        hasDeviceTools,
        orchestrationDelivered: false,
        deviceInstructionsDelivered: false,
      });
    assert.include(firstRun(true), L3_CODE_DEVICE_TOOL_INSTRUCTIONS);
    assert.notInclude(firstRun(false), "## L3 Code devices");

    const laterRun = (deviceInstructionsDelivered: boolean) =>
      l3OrchestrationPrompt({
        prompt: "Check the login screen.",
        hasL3Mcp: true,
        hasDeviceTools: true,
        orchestrationDelivered: true,
        deviceInstructionsDelivered,
      });
    assert.include(laterRun(false), L3_CODE_DEVICE_TOOL_INSTRUCTIONS);
    assert.notInclude(laterRun(false), L3_CODE_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(laterRun(true), "Check the login screen.");

    // A provider's own guidance reaches a conversation that already had the rest.
    const providerRun = (providerInstructionsDelivered: boolean) =>
      l3OrchestrationPrompt({
        prompt: "Check the login screen.",
        hasL3Mcp: true,
        hasDeviceTools: false,
        orchestrationDelivered: true,
        deviceInstructionsDelivered: false,
        providerInstructions: "Mark awaited shells.",
        providerInstructionsDelivered,
      });
    assert.include(providerRun(false), "Mark awaited shells.");
    assert.notInclude(providerRun(false), L3_CODE_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(providerRun(true), "Check the login screen.");
  });

  it("reach ACP agents again when device access changes mid-thread", () => {
    const state = { interactionMode: "default", hasL3Mcp: true, hasDeviceTools: false } as const;
    const withDevices = l3AcpPromptWithInstructions({
      prompt: "Check the login screen.",
      state: { ...state, hasDeviceTools: true },
      previousState: state,
    });
    assert.include(withDevices, L3_CODE_DEVICE_TOOL_INSTRUCTIONS);
    assert.equal(
      l3AcpPromptWithInstructions({ prompt: "Again.", state, previousState: state }),
      "Again.",
    );
    assert.notInclude(l3AcpPromptWithInstructions({ prompt: "Hi.", state }), "## L3 Code devices");
    const withProxy = l3AcpPromptWithInstructions({
      prompt: "Render a chart.",
      state: { ...state, toolExposure: "deferred-proxy" },
    });
    assert.include(withProxy, "including `delegate_task`");
    assert.include(withProxy, "tool_call({ name, arguments })");
    assert.notInclude(l3AcpPromptWithInstructions({ prompt: "Hi.", state }), "tool_call(");
  });
});
