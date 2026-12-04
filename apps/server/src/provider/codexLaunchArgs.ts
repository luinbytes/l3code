import { tokenizeCliArgs } from "@t3tools/shared/cliArgs";
import { compareSemverVersions, parseSemver } from "@t3tools/shared/semver";

const T3CODE_CODEX_LAUNCH_ARGS_ENV = "T3CODE_CODEX_LAUNCH_ARGS";

export const resolveCodexLaunchArgs = (
  launchArgs?: string,
  environment: NodeJS.ProcessEnv = process.env,
) => {
  const override = environment[T3CODE_CODEX_LAUNCH_ARGS_ENV];
  return override?.trim() ? override : launchArgs?.trim() || "";
};

const codexLaunchArgv = (launchArgs?: string): ReadonlyArray<string> => tokenizeCliArgs(launchArgs);

export const codexUsesStrictConfig = (launchArgs?: string) =>
  codexLaunchArgv(launchArgs).includes("--strict-config");

export const codexAppServerArgs = (launchArgs?: string, strictConfigVersion?: string | null) => {
  const args = codexLaunchArgv(launchArgs);
  // Strict config rejects this key before Codex 0.154. Leave unknown versions untouched.
  const setUnloadDelay =
    !args.includes("--strict-config") ||
    (strictConfigVersion != null &&
      parseSemver(strictConfigVersion) !== null &&
      compareSemverVersions(strictConfigVersion, "0.154.0") >= 0);
  return ["app-server", ...(setUnloadDelay ? ["-c", "thread_unload_delay_secs=0"] : []), ...args];
};

interface LaunchArgFilter {
  readonly switches: ReadonlySet<string>;
  readonly valueFlags: ReadonlySet<string>;
  readonly inlinePrefixes: ReadonlyArray<string>;
}

const SHARED_VALUE_FLAGS = ["--config", "-c", "--enable", "--disable"];
const SHARED_INLINE_PREFIXES = ["--config=", "-c=", "--enable=", "--disable="];

const MCP_LIST_FILTER: LaunchArgFilter = {
  switches: new Set(),
  valueFlags: new Set([...SHARED_VALUE_FLAGS, "--profile", "-p"]),
  inlinePrefixes: [...SHARED_INLINE_PREFIXES, "--profile=", "-p="],
};

const EXEC_FILTER: LaunchArgFilter = {
  switches: new Set(["--strict-config", "--oss"]),
  valueFlags: new Set([...SHARED_VALUE_FLAGS, "--local-provider", "--profile", "-p"]),
  inlinePrefixes: [...SHARED_INLINE_PREFIXES, "--local-provider=", "--profile=", "-p="],
};

const filterLaunchArgs = (launchArgs: string | undefined, allowed: LaunchArgFilter) => {
  const args = codexLaunchArgv(launchArgs);
  const kept: Array<string> = [];

  for (let index = 0; index < args.length; index++) {
    const rawArg = args[index];
    if (rawArg === undefined) continue;
    const arg = rawArg.replace(/^(-[cp])(?=[^=])/u, "$1=");

    if (allowed.switches.has(arg)) {
      kept.push(arg);
    } else if (allowed.valueFlags.has(arg)) {
      const value = args[index + 1];
      if (value !== undefined && !value.startsWith("-")) {
        kept.push(arg, value);
        index++;
      }
    } else if (allowed.inlinePrefixes.some((prefix) => arg.startsWith(prefix))) {
      kept.push(arg);
    }
  }

  return kept;
};

const MCP_LIST_DISABLED_FEATURES = new Set(["apps", "connectors", "plugins"]);
const EXEC_DISABLED_FEATURES = new Set([...MCP_LIST_DISABLED_FEATURES, "hooks", "codex_hooks"]);
// Codex has no switch for all tools; these cover every one that reads files, runs code, or browses.
const TOOL_FEATURES = new Set([
  "shell_tool",
  "unified_exec",
  "view_image",
  "browser_use",
  "computer_use",
  "image_generation",
  "multi_agent",
]);
const TOOL_CONFIG_KEYS = new Set([
  "features",
  "tools",
  "tools.web_search",
  "web_search",
  ...[...TOOL_FEATURES].map((feature) => `features.${feature}`),
]);

export const CODEX_TOOL_FREE_ARGS = [
  ...[...TOOL_FEATURES].map((feature) => `features.${feature}=false`),
  'web_search="disabled"',
].flatMap((value) => ["--config", value]);

const OVERRIDE_FLAG = /^(--enable|--config|-c)(?:=([\s\S]*))?$/u;

const omitOverrides = (
  args: ReadonlyArray<string>,
  omit: (flag: string, value: string) => boolean,
) => {
  const kept: Array<string> = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    const match = OVERRIDE_FLAG.exec(arg);
    const inline = match?.[2];
    const value = inline ?? (match ? args[index + 1] : undefined);
    if (match && value !== undefined && omit(match[1]!, value)) {
      if (inline === undefined) index++;
      continue;
    }
    kept.push(arg);
  }
  return kept;
};

// Codex can apply explicit --enable flags, and with codex 0.172 even -c enables, after trailing -c overrides.
const omitEnables =
  (features: ReadonlySet<string>, configKeys: ReadonlySet<string> = new Set()) =>
  (flag: string, value: string) =>
    flag === "--enable" ? features.has(value) : configKeys.has(value.split("=", 1)[0]!.trim());

/** `toolFree` also drops every launch arg that could turn a tool back on. */
export const codexExecLaunchArgs = (launchArgs?: string, toolFree = false) =>
  omitOverrides(
    filterLaunchArgs(launchArgs, EXEC_FILTER),
    toolFree
      ? omitEnables(new Set([...EXEC_DISABLED_FEATURES, ...TOOL_FEATURES]), TOOL_CONFIG_KEYS)
      : omitEnables(EXEC_DISABLED_FEATURES),
  );

export const codexMcpListLaunchArgs = (launchArgs?: string) =>
  omitOverrides(
    filterLaunchArgs(launchArgs, MCP_LIST_FILTER),
    omitEnables(MCP_LIST_DISABLED_FEATURES),
  );
