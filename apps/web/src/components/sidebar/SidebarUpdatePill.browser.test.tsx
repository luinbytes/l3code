import { BearerConnectionTarget } from "@l3tools/client-runtime/connection";
import { serverUpdateStateAtom } from "@l3tools/client-runtime/state/server";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  ServerConfig,
  type DesktopUpdateState,
  type ServerUpdateStatus,
} from "@l3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import type { useProviderUpdates } from "../ProviderUpdatesAction";
import type { useServerUpdateCandidates } from "../ServerUpdatesDialog";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { serverEnvironment } from "~/state/server";

import "~/index.css";
import { act, fakeTimers, render } from "../../../test/render";
import { SidebarUpdatePill } from "./SidebarUpdatePill";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    isElectron: true,
    update: null as DesktopUpdateState | null,
    candidates: [] as ReturnType<typeof useServerUpdateCandidates>,
    offline: false,
    online: false,
    providerMachines: [] as ReturnType<typeof useProviderUpdates>["machines"],
    updateProvider: vi.fn(),
    updateServer: vi.fn(),

    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
});
vi.mock("../../state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribe,
    () => mocks.update,
  ),
}));
vi.mock("../../env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../env")>()),
  get isElectron() {
    return mocks.isElectron;
  },
}));
vi.mock(import("../ServerUpdatesDialog"), async (original) => ({
  ...(await original()),
  useServerUpdateCandidates: () => mocks.candidates,
}));
vi.mock(import("../ServerUpdateAction"), async (original) => ({
  ...(await original()),
  useServerUpdate: () => mocks.updateServer,
}));
vi.mock(import("../ProviderUpdatesAction"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useProviderUpdates: () => ({
      machines: mocks.providerMachines,
      updateAll: async () => [],
      updateOne: mocks.updateProvider,
    }),
  };
});
const onlineId = EnvironmentId.make("online");
const config = Schema.decodeSync(ServerConfig)({
  environment: {
    environmentId: onlineId,
    label: "Online server",
    platform: { os: "linux", arch: "x64" },
    serverVersion: "0.0.49",
    capabilities: { repositoryIdentity: true, serverUpdateStatus: true },
  },
  auth: {
    policy: "loopback-browser",
    bootstrapMethods: ["one-time-token"],
    sessionMethods: ["browser-session-cookie"],
    sessionCookieName: "l3_session",
  },
  cwd: "/workspace",
  keybindingsConfigPath: "/workspace/keybindings.json",
  keybindings: [],
  issues: [],
  providers: [],
  availableEditors: [],
  observability: {
    logsDirectoryPath: "/workspace/logs",
    localTracingEnabled: false,
    otlpTracesEnabled: false,
    otlpMetricsEnabled: false,
  },
  settings: {},
});

vi.mock(import("~/state/environments"), async (original) => {
  function environment(
    environmentId: EnvironmentId,
    label: string,
    phase: "connected" | "offline",
  ) {
    const target = new BearerConnectionTarget({
      environmentId,
      label,
      connectionId: environmentId,
    });
    return {
      environmentId,
      label,
      displayUrl: null,
      pinned: false,
      entry: { target, profile: Option.none(), enabled: true },
      connection: { phase, error: null, traceId: null },
      serverConfig: phase === "connected" ? config : null,
      refusedRouteIds: [],
    };
  }
  return {
    ...(await original()),
    useEnvironments: () => ({
      isReady: true,
      networkStatus: "online",
      presentationById: new Map(),
      environments: [
        ...(mocks.online ? [environment(onlineId, "Online server", "connected")] : []),
        ...(mocks.offline
          ? [environment(EnvironmentId.make("offline"), "Offline server", "offline")]
          : []),
      ],
    }),
  };
});
function availableUpdate(releaseNotes: DesktopUpdateState["releaseNotes"]): DesktopUpdateState {
  return {
    enabled: true,
    status: "available",
    channel: "latest",
    currentVersion: "0.0.49",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: "0.0.50",
    downloadedVersion: null,
    releaseNotes,
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
  };
}

function setup(update: DesktopUpdateState | null) {
  mocks.isElectron = true;
  mocks.update = update;
  mocks.candidates = [];
  mocks.offline = false;
  mocks.online = false;
  mocks.updateServer.mockReset();
  mocks.providerMachines = [];
  mocks.updateProvider.mockReset();
}

describe("SidebarUpdatePill update everything", () => {
  function setupFleet(state: DesktopUpdateState) {
    setup(state);
    mocks.offline = true;
    const environment = { environmentId: EnvironmentId.make("remote"), label: "Remote server" };
    mocks.candidates = [
      { environment, offer: { kind: "available", version: "0.0.50" }, desktopOwned: false },
    ];
    return environment;
  }

  it("waits for the remote server before updating the desktop-owned server", async () => {
    const remote = setupFleet({ ...availableUpdate([]), status: "idle", availableVersion: null });
    const local = { environmentId: EnvironmentId.make("local"), label: "Local server" };
    const localCandidate = {
      environment: local,
      offer: { kind: "available", version: "0.0.50" } as const,
      desktopOwned: true,
    };
    const started = Promise.withResolvers<void>();
    const remoteResult = Promise.withResolvers<boolean>();
    mocks.updateServer.mockImplementation((environment) => {
      if (environment !== remote) return true;
      started.resolve();
      return remoteResult.promise;
    });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));
    const dialog = page.getByRole("dialog");
    mocks.candidates = [localCandidate, ...mocks.candidates];
    await screen.rerender(<SidebarUpdatePill />);
    await expect.element(dialog.getByText(local.label)).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Update all" }));
    await started.promise;
    try {
      expect(mocks.updateServer.mock.calls).toEqual([[remote, "0.0.50"]]);
    } finally {
      await act(() => remoteResult.resolve(true));
    }
    await expect
      .element(
        dialog
          .getByRole("listitem")
          .filter({ hasText: local.label })
          .getByText("Updated to 0.0.50."),
      )
      .toBeVisible();
    expect(mocks.updateServer.mock.calls).toEqual([
      [remote, "0.0.50"],
      [local, "0.0.50"],
    ]);
  });

  it("refreshes a rejected version and waits for confirmation of the new offer", async () => {
    const environment = setupFleet({
      ...availableUpdate([]),
      status: "idle",
      availableVersion: null,
    });
    const state = serverUpdateStateAtom(environment.environmentId);
    using _resetState = {
      [Symbol.dispose]: () => appAtomRegistry.set(state, { status: "idle" }),
    };
    const refreshed = Atom.make(
      AsyncResult.success<ServerUpdateStatus>({
        currentVersion: "0.0.49",
        latestVersion: "0.0.51",
        updateAvailable: true,
        updater: "boot-service",
      }),
    );
    using refresh = vi.spyOn(serverEnvironment, "refreshUpdateStatus").mockReturnValue(refreshed);
    mocks.updateServer
      .mockImplementationOnce(() => {
        appAtomRegistry.set(state, {
          status: "failed",
          stage: "downloading",
          fromVersion: "0.0.49",
          targetVersion: "0.0.50",
          message:
            "l3@0.0.50 is not the current L3 Code release (0.0.51). Check for updates and confirm again.",
          offerChanged: true,
        });
        return false;
      })
      .mockResolvedValueOnce(true);
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));
    const dialog = page.getByRole("dialog");
    const updateAll = dialog.getByRole("button", { name: "Update all" });
    await userEvent.click(updateAll);
    const retry = dialog.getByRole("button", { name: "Retry" });
    await expect.element(retry).toBeVisible();
    expect(refresh).toHaveBeenCalledExactlyOnceWith(appAtomRegistry, environment.environmentId);
    await expect.element(updateAll).toBeDisabled();
    await expect.element(retry).toBeDisabled();

    mocks.candidates = [
      { environment, offer: { kind: "available", version: "0.0.51" }, desktopOwned: false },
    ];
    await screen.rerender(<SidebarUpdatePill />);
    await expect.element(dialog.getByText("Ready to update to 0.0.51")).toBeVisible();
    expect(mocks.updateServer.mock.calls).toEqual([[environment, "0.0.50"]]);

    await userEvent.click(retry);
    await expect.element(dialog.getByText("Updated to 0.0.51.")).toBeVisible();
    expect(mocks.updateServer.mock.calls).toEqual([
      [environment, "0.0.50"],
      [environment, "0.0.51"],
    ]);
  });

  it("leaves the desktop-owned server pending when a remote update fails", async () => {
    const remote = setupFleet({ ...availableUpdate([]), status: "idle", availableVersion: null });
    const local = { environmentId: EnvironmentId.make("local"), label: "Local server" };
    mocks.candidates.push({
      environment: local,
      offer: { kind: "available", version: "0.0.50" },
      desktopOwned: true,
    });
    mocks.updateServer.mockResolvedValueOnce(false).mockResolvedValue(true);

    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));
    const dialog = page.getByRole("dialog");
    await userEvent.click(dialog.getByRole("button", { name: "Update all" }));
    await expect.element(dialog.getByRole("button", { name: "Retry" })).toBeEnabled();
    expect(mocks.updateServer.mock.calls).toEqual([[remote, "0.0.50"]]);
    await expect
      .element(
        dialog
          .getByRole("listitem")
          .filter({ hasText: local.label })
          .getByText("Ready to update to 0.0.50"),
      )
      .toBeVisible();
  });

  it("lists offline servers and retries a failed server before restarting the app", async () => {
    const state = availableUpdate([]);
    const environment = setupFleet(state);
    const driver = ProviderDriverKind.make("codex");
    const instanceId = ProviderInstanceId.make("codex");
    const candidate = {
      instanceId,
      driver,
      enabled: true,
      installed: true,
      version: "1.0.0",
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-10-21T00:00:00.000Z",
      models: [],
      slashCommands: [],
      skills: [],
      versionAdvisory: {
        status: "behind_latest",
        currentVersion: "1.0.0",
        latestVersion: "1.1.0",
        updateCommand: "npm install -g @openai/codex",
        canUpdate: true,
        checkedAt: "2026-10-21T00:00:00.000Z",
        message: "Update available.",
      },
    } satisfies NonNullable<(typeof mocks.providerMachines)[number]>["candidates"][number];
    mocks.providerMachines = [{ ...environment, candidates: [candidate] }];
    mocks.updateProvider.mockResolvedValue({
      environmentId: environment.environmentId,
      machineLabel: environment.label,
      driver,
      instanceId,
      result: AsyncResult.success({
        providers: [{ ...candidate, updateState: { status: "succeeded" } }],
      }),
    });
    mocks.updateServer.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const downloadUpdate = vi.fn().mockResolvedValue({ accepted: true, completed: true, state });
    const installUpdate = vi.fn().mockResolvedValue({ accepted: true, completed: true, state });
    using _bridge = {
      [Symbol.dispose]: () => vi.unstubAllGlobals(),
    };
    vi.stubGlobal("desktopBridge", {
      downloadUpdate,
      installUpdate,
      getUpdateState: async () => state,
      onUpdateState: () => () => {},
      getLocalEnvironmentEnabled: () => false,
      getLocalEnvironmentBootstraps: () => [],
    });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("Offline server")).toBeVisible();
    await expect.element(dialog.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("L3 Code")).toBeVisible();
    await expect.element(dialog.getByText("Remote server · Codex")).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Update all" }));
    await userEvent.click(dialog.getByRole("button", { name: "Retry" }));
    await expect.element(dialog.getByText("Updated to 0.0.50.")).toBeVisible();
    expect(mocks.updateServer.mock.calls).toEqual([
      [environment, "0.0.50"],
      [environment, "0.0.50"],
    ]);
    expect(installUpdate).not.toHaveBeenCalled();

    await userEvent.click(dialog.getByRole("button", { name: "Update all" }));
    await vi.waitFor(() => expect(installUpdate).toHaveBeenCalledOnce());
    expect(downloadUpdate).toHaveBeenCalledOnce();
    expect(mocks.updateProvider).toHaveBeenCalledOnce();
    expect(mocks.updateProvider).toHaveBeenCalledBefore(mocks.updateServer);
    expect(mocks.updateServer).toHaveBeenCalledTimes(2);
  });

  it("offers the pinned manual release link beside an automatic server update", async () => {
    setupFleet({
      ...availableUpdate([]),
      enabled: false,
      status: "disabled",
      availableVersion: null,
      manualUpdate: true,
    });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    await expect
      .element(page.getByRole("dialog").getByRole("link", { name: "Update manually" }))
      .toHaveAttribute("href", "https://github.com/luinbytes/l3code/releases");
  });

  it("still surfaces the update button for remote or provider updates when desktop updates are disabled", async () => {
    const disabled: DesktopUpdateState = {
      ...availableUpdate([]),
      enabled: false,
      status: "disabled",
      availableVersion: null,
      message: "Automatic updates on Linux require the AppImage or the .deb package.",
    };
    const checkForUpdate = vi.fn(async () => ({ checked: false, state: disabled }));
    using _bridge = {
      [Symbol.dispose]: () => vi.unstubAllGlobals(),
    };
    vi.stubGlobal("desktopBridge", { checkForUpdate });
    setupFleet(disabled);
    await using screen = await render(<SidebarUpdatePill />);

    const button = screen.getByRole("button", { name: "Update everything" });
    await expect.element(button).toBeVisible();
    await userEvent.click(button);

    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(checkForUpdate).not.toHaveBeenCalled();
  });
});

it("refreshes server offers while the sidebar is mounted and stops on unmount", async () => {
  setup(null);
  mocks.isElectron = false;
  mocks.online = true;
  using refresh = vi
    .spyOn(serverEnvironment, "refreshUpdateStatus")
    .mockReturnValue(Atom.make(AsyncResult.initial()));
  // The first mount registers the interval.
  using _timers = fakeTimers();
  await using screen = await render(<SidebarUpdatePill />);
  expect(refresh).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTime(10 * 60_000));
  expect(refresh).toHaveBeenCalledExactlyOnceWith(appAtomRegistry, EnvironmentId.make("online"));

  await screen.unmount();
  await act(() => vi.advanceTimersByTime(10 * 60_000));
  expect(refresh).toHaveBeenCalledOnce();
});
