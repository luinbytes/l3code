import { describe, expect, it, vi } from "vite-plus/test";
import type { DesktopUpdateState } from "@l3tools/contracts";

import {
  canCheckForUpdate,
  getDesktopUpdateButtonTooltip,
  getDesktopUpdateIdleTooltip,
  getDesktopUpdateActionError,
  getDesktopUpdateReleaseHistoryUrl,
  getDesktopUpdateReleaseUrl,
  installDesktopUpdate,
  resolveDesktopUpdateButtonAction,
} from "./desktopUpdate.logic";

const baseState: DesktopUpdateState = {
  enabled: true,
  status: "idle",
  channel: "latest",
  currentVersion: "1.0.0",
  hostArch: "x64",
  appArch: "x64",
  runningUnderArm64Translation: false,
  availableVersion: null,
  downloadedVersion: null,
  releaseNotes: [],
  omittedReleaseCount: 0,
  downloadPercent: null,
  checkedAt: null,
  message: null,
  errorContext: null,
  canRetry: false,
};

describe("desktop update button state", () => {
  it("keeps retry action available after a download error", () => {
    const state: DesktopUpdateState = {
      ...baseState,
      status: "error",
      availableVersion: "1.1.0",
      message: "network timeout",
      errorContext: "download",
      canRetry: true,
    };
    expect(resolveDesktopUpdateButtonAction(state)).toBe("download");
    expect(getDesktopUpdateButtonTooltip(state)).toContain("Click to retry");
  });

  it("reports an install the desktop refuses after accepting it", async () => {
    const downloaded: DesktopUpdateState = {
      ...baseState,
      status: "downloaded",
      availableVersion: "1.1.0",
      downloadedVersion: "1.1.0",
    };
    const failed: DesktopUpdateState = {
      ...downloaded,
      message: "OSStatus error -60006.",
      errorContext: "install",
      canRetry: true,
    };
    const listeners = new Set<(state: DesktopUpdateState) => void>();
    const emit = (state: DesktopUpdateState) => listeners.forEach((listener) => listener(state));
    const install = installDesktopUpdate({
      onUpdateState: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      installUpdate: async () => {
        // A retry's pre-install check can restore the previous failure before the restart starts.
        emit(failed);
        return { accepted: true, completed: false, state: downloaded };
      },
    });
    let settled = false;
    void install.then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    emit(failed);
    const result = await install;
    expect(getDesktopUpdateActionError(result)).toBe("OSStatus error -60006.");
    expect(listeners.size).toBe(0);
  });

  it("prefers a newly available release over a stale downloaded version", () => {
    const state: DesktopUpdateState = {
      ...baseState,
      status: "available",
      availableVersion: "1.2.0",
      downloadedVersion: "1.1.0",
    };
    expect(resolveDesktopUpdateButtonAction(state)).toBe("download");
  });

  it("pins the releases page and tag even if a build repository is configured", () => {
    using _environment = {
      [Symbol.dispose]: () => vi.unstubAllEnvs(),
    };
    vi.stubEnv("L3CODE_DESKTOP_UPDATE_REPOSITORY", "another-owner/another-project");
    expect(getDesktopUpdateReleaseHistoryUrl()).toBe(
      "https://github.com/luinbytes/l3code/releases",
    );
    expect(getDesktopUpdateReleaseUrl("1.2.3")).toBe(
      "https://github.com/luinbytes/l3code/releases/tag/v1.2.3",
    );
  });
});

describe("manual desktop updates", () => {
  const manualState: DesktopUpdateState = {
    ...baseState,
    enabled: false,
    status: "disabled",
    message: "L3 Code does not update itself on macOS or Windows yet.",
    manualUpdate: true,
  };

  it("points to the releases page instead of an update check", () => {
    expect(canCheckForUpdate(manualState)).toBe(false);
    expect(getDesktopUpdateIdleTooltip(manualState)).toEqual({
      title: "Update manually",
      detail:
        "L3 Code can't update itself on this platform yet. Download new versions from the releases page.",
    });
    expect(getDesktopUpdateReleaseHistoryUrl()).toBe(
      "https://github.com/luinbytes/l3code/releases",
    );
  });

  it("lets a managed policy's denial win over the manual state", () => {
    expect(getDesktopUpdateIdleTooltip(manualState, "Example Corp manages updates.")).toEqual({
      title: "Updates unavailable",
      detail: "Example Corp manages updates.",
    });
  });
});
