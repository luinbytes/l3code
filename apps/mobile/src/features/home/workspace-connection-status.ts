import * as Workspace from "@l3tools/client-runtime/state/workspace";

import { m } from "../../i18n/messages";
import type { WorkspaceState } from "../../state/workspaceModel";

export type { WorkspaceConnectionStatusPresentation } from "@l3tools/client-runtime/state/workspace";

export function workspaceConnectionStatusPresentation(
  state: WorkspaceState,
  resolve = m,
  syncingRows = false,
) {
  return Workspace.workspaceConnectionStatusPresentation(state, resolve, syncingRows);
}
