import { useMemo } from "react";

import type { EnvironmentThreadShell } from "@l3tools/client-runtime/state/shell";
import {
  createThreadRowProviderInstanceResolver,
  type ThreadRowProviderInstance,
} from "@l3tools/client-runtime/state/thread-provider-instance";
import type { EnvironmentId } from "@l3tools/contracts";

import type { ThreadListProvider } from "../../state/thread-list-environments";

export {
  createThreadRowProviderInstanceResolver,
  resolveThreadProviderInstance,
  type ThreadRowProviderInstance,
} from "@l3tools/client-runtime/state/thread-provider-instance";

export function useThreadRowProviderInstanceResolver(
  providersByEnvironmentId: ReadonlyMap<EnvironmentId, ReadonlyArray<ThreadListProvider>>,
): (thread: EnvironmentThreadShell) => ThreadRowProviderInstance | null {
  return useMemo(
    () => createThreadRowProviderInstanceResolver(providersByEnvironmentId),
    [providersByEnvironmentId],
  );
}
