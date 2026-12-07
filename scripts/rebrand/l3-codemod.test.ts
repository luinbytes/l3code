// oxlint-disable effecttsgo/node-builtin-import -- the codemod test drives real git checkouts and files.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

import {
  createCodemod,
  parseAllowlist,
  rekeyCatalog,
  scanLines,
  type RulesFile,
} from "./l3-codemod.ts";

const rules: RulesFile = JSON.parse(
  NodeFS.readFileSync(NodePath.join(import.meta.dirname, "rules.json"), "utf8"),
);
const allowlist = parseAllowlist(
  NodeFS.readFileSync(NodePath.join(import.meta.dirname, "allowlist.txt"), "utf8"),
);
const codemod = createCodemod(rules, allowlist);
const rewrite = (text: string, path = "apps/web/src/example.ts") =>
  codemod.rewriteContent(path, text).text;

describe("ordered mapping", () => {
  it.each([
    [
      "1: upstream repo",
      "github.com/pingdotgg/t3code/releases Pingdotgg/T3code PingDotGG/T3Code",
      "github.com/luinbytes/l3code/releases Luinbytes/L3code LuinBytES/L3Code",
    ],
    ["2: package scope", 'import "@t3tools/shared/x"', 'import "@l3tools/shared/x"'],
    ["3: id namespace", "com.t3tools.t3code.dev", "com.l3tools.l3code.dev"],
    [
      "4: env prefix",
      'process.env.T3CODE_HOME, __T3CODE_CHANNEL__, "T3CODE://pair", "T3CODE"',
      'process.env.L3CODE_HOME, __L3CODE_CHANNEL__, "L3CODE://pair", "L3CODE"',
    ],
    ["5: product name", "Welcome to T3 Code", "Welcome to L3 Code"],
    ["6: capitalised forms", "T3Code T3-Code T3_CODE_TOOLS", "L3Code L3-Code L3_CODE_TOOLS"],
    [
      "7: lowercase forms",
      "t3code t3-code mcp__t3_code__x t3CodeRange",
      "l3code l3-code mcp__l3_code__x l3CodeRange",
    ],
    ["8: constants", "T3_HOME T3_MCP_URL", "L3_HOME L3_MCP_URL"],
    [
      "9: compound identifiers",
      "T3Wordmark hasT3Mcp HybridT3HighlightsSpec isT3UI T3SECRET BUILDING_T3HIGHLIGHTS_WITH",
      "L3Wordmark hasL3Mcp HybridL3HighlightsSpec isL3UI L3SECRET BUILDING_L3HIGHLIGHTS_WITH",
    ],
    [
      "10: standalone",
      "T3 threads, T3-owned, T3.workflow(, /tmp/.mount_T3abc",
      "L3 threads, L3-owned, L3.workflow(, /tmp/.mount_L3abc",
    ],
    [
      "11: lowercase token",
      "t3 pair .t3/userdata t3.json t3-thread://v1/ t3_thread_read __t3f t3highlights",
      "l3 pair .l3/userdata l3.json l3-thread://v1/ l3_thread_read __l3f l3highlights",
    ],
  ])("rule %s", (_, input, output) => {
    expect(rewrite(input)).toBe(output);
  });

  it("treats escape sequences as boundaries", () => {
    expect(rewrite("'x\\nT3.workflow(\"a\")'")).toBe("'x\\nL3.workflow(\"a\")'");
    expect(rewrite("`${source}\\nt3McpExtension(pi)`")).toBe("`${source}\\nl3McpExtension(pi)`");
    expect(rewrite('"\\x1b[1;36mt3code\\x1b[0m"')).toBe('"\\x1b[1;36ml3code\\x1b[0m"');
    expect(rewrite('"\\ue000t3math"')).toBe('"\\ue000l3math"');
    expect(rewrite('"green\\t3\\tx \\\\t3"')).toBe('"green\\t3\\tx \\\\l3"');
  });

  it("rewrites paths with the same rules", () => {
    expect(codemod.rewritePath("apps/mobile/modules/t3-terminal/T3Terminal.podspec")).toBe(
      "apps/mobile/modules/l3-terminal/L3Terminal.podspec",
    );
    expect(codemod.rewritePath("oxlint-plugin-t3code/index.ts")).toBe(
      "oxlint-plugin-l3code/index.ts",
    );
    expect(codemod.rewritePath("expo/modules/t3terminal/T3TerminalModule.kt")).toBe(
      "expo/modules/l3terminal/L3TerminalModule.kt",
    );
  });

  it("is idempotent", () => {
    const once = rewrite("T3 Code t3code T3_HOME hasT3Mcp t3.json @t3tools/x pingdotgg/t3code");
    expect(rewrite(once)).toBe(once);
  });
});

describe("exclusions", () => {
  it.each([
    ["number suffixes", "default32 uint32 Float32Array Int32Array React3 CONCAT3 Bit32 t32 T35"],
    ["legal entity", "Copyright T3 Tools, Inc. and T3 Tools Inc."],
    ["another product", "T3 Chat t3.chat t3-chat-dark T3_CHAT_THEME T3ChatLink"],
    [
      "fork tarball versions",
      "deps/react-native-screens-5.0.0-t3.63.tgz pierre-words-0.2.2-t3.4-7c04b7f1.tgz",
    ],
    ["upstream PR links", "see https://github.com/pingdotgg/t3code/pull/42 and /issues/7"],
    ["mixed-case upstream PR links", "https://github.com/PingDotGG/T3Code/pulls/21353"],
    ["upstream commit links", "https://github.com/pingdotgg/t3code/commit/0a1b2c3d"],
    ["a person's handle", 'login: "t3dotgg", https://x.com/t3dotgg'],
    ["upstream issue refs", 'source: "pingdotgg/t3code#40562", /pingdotgg\\/t3code#\\d+$/'],
    [
      "base64 runs",
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mT3T3t3Bw",
    ],
  ])("keeps %s", (_, input) => {
    expect(rewrite(input)).toBe(input);
  });

  it("does not mistake URL paths for hashes", () => {
    expect(rewrite("https://github.com/T3Tools/T3Code/pull/123/files")).toBe(
      "https://github.com/L3Tools/L3Code/pull/123/files",
    );
  });

  it("renames the rest of an upstream-link line", () => {
    expect(rewrite("T3 Code issue https://github.com/pingdotgg/t3code/issues/12")).toBe(
      "L3 Code issue https://github.com/pingdotgg/t3code/issues/12",
    );
  });

  it("skips vendored, generated and legal paths", () => {
    for (const path of [
      ".repos/effect/README.md",
      "third-party-licenses/x.txt",
      "pnpm-lock.yaml",
      "LICENSE",
      "patches/@cursor__sdk@1.5.4.patch",
      "scripts/rebrand/PLAN.md",
      "packages/shared/src/legacyT3.ts",
    ]) {
      expect(codemod.skipsContent(path)).toBe(true);
    }
    expect(codemod.rewritePath(".repos/t3code/x.ts")).toBe(".repos/t3code/x.ts");
    expect(codemod.rewritePath("apps/mobile/deps/react-native-screens-5.0.0-t3.63.tgz")).toBe(
      "apps/mobile/deps/react-native-screens-5.0.0-t3.63.tgz",
    );
  });

  it("rewrites only import paths in migrations", () => {
    const source = [
      'import { x } from "@t3tools/shared/x";',
      "const y = await import('@t3tools/contracts');",
      "// `t3 doctor` rebuilds this",
      "payload_json LIKE '%t3-citation://%'",
    ].join("\n");
    expect(rewrite(source, "apps/server/src/persistence/Migrations/081_X.ts")).toBe(
      [
        'import { x } from "@l3tools/shared/x";',
        "const y = await import('@l3tools/contracts');",
        "// `t3 doctor` rebuilds this",
        "payload_json LIKE '%t3-citation://%'",
      ].join("\n"),
    );
  });

  it("rewrites only added lines in patches", () => {
    const patch = [
      "--- a/t3.js",
      "+++ b/t3.js",
      " const t3 = 1;",
      "-old T3 Code",
      "+// Patched in T3 Code",
    ].join("\n");
    expect(rewrite(patch, "patches/foo@1.0.0.patch")).toBe(
      [
        "--- a/t3.js",
        "+++ b/t3.js",
        " const t3 = 1;",
        "-old T3 Code",
        "+// Patched in L3 Code",
      ].join("\n"),
    );
  });
});

describe("fixture repo paths", () => {
  const fixture = "packages/client-runtime/src/changeRequestLinks.test.ts";
  const text = [
    'owner: "pingdotgg", name: "l3code"',
    'url: "https://github.com/pingdotgg/t3code/pull/7", ref: "pingdotgg/t3code#7"',
    'other: "pingdotgg/api#7"',
  ].join("\n");

  it("renames upstream links, refs and a quoted owner in fixture files", () => {
    expect(rewrite(text, fixture)).toBe(
      [
        'owner: "luinbytes", name: "l3code"',
        'url: "https://github.com/luinbytes/l3code/pull/7", ref: "luinbytes/l3code#7"',
        'other: "pingdotgg/api#7"',
      ].join("\n"),
    );
  });

  it("keeps upstream links, refs and owners everywhere else", () => {
    expect(rewrite(text, "packages/client-runtime/src/other.test.ts")).toBe(text);
  });
});

describe("deletePaths", () => {
  it.each([
    ["infra/relay/src/worker.ts", true],
    ["apps/web/src/cloud/new-upstream-file.ts", true],
    [".coderabbit.config.ts", true],
    ["apps/web/src/cloudy.ts", false],
    ["apps/server/src/cloud/bootService.ts", false],
    ["infra", false],
    // Upstream workflows and actions never reach a sync branch; L3's come back in the stack.
    [".github/workflows/ci.yml", true],
    [".github/workflows/new-upstream-workflow.yml", true],
    [".github/actions/setup-ci-deps/action.yml", true],
    [".github/actions/new-upstream-action/action.yml", true],
    [".github/ISSUE_TEMPLATE/via-triage.yml", false],
    [".github/triage/PLAYBOOK.md", false],
    [".github/SECURITY.md", false],
    [".github/scripts/ci-changes.cjs", false],
  ])("%s -> %s", (path, deleted) => {
    expect(codemod.deletesPath(path)).toBe(deleted);
  });

  it("only lists paths the rename rules leave unchanged", () => {
    for (const entry of rules.deletePaths) expect(codemod.rewritePath(entry)).toBe(entry);
  });
});

describe("deleteLines", () => {
  const web = "apps/web/src/state/environments.ts";
  it("drops whole properties and array elements naming removed T3 service fields", () => {
    expect(
      rewrite(
        "const a = {\n  id,\n  relayManaged: hasRelayRoute(entry),\n  pinned: false,\n};",
        web,
      ),
    ).toBe("const a = {\n  id,\n  pinned: false,\n};");
    expect(
      rewrite(
        'env = {\n  T3CODE_TELEMETRY_ENABLED: "false",\n};\nnames = [\n  "T3CODE_TELEMETRY_ENABLED",\n  "DO_NOT_TRACK",\n];',
        "apps/desktop/src/shell/DesktopShellEnvironment.ts",
      ),
    ).toBe('env = {\n};\nnames = [\n  "DO_NOT_TRACK",\n];');
    expect(
      rewrite("Schema.Struct({\n  relayManaged: Schema.optionalKey(Schema.Boolean),\n});", web),
    ).toBe("Schema.Struct({\n});");
  });

  it("keeps call arguments, statements, interface members and multi-line values", () => {
    const telemetry = "apps/desktop/src/shell/DesktopShellEnvironment.test.ts";
    // Upstream window.test.ts: the first argument of a multi-line assert.deepEqual.
    const argument = [
      "assert.deepEqual(",
      '  yield* relayTelemetryEnabled({}, undefined, { T3CODE_TELEMETRY_ENABLED: "false" }),',
      "  { beforeDiscovery: null },",
      ");",
    ].join("\n");
    expect(rewrite(argument, telemetry)).toBe(argument.replace("T3CODE", "L3CODE"));
    const call = 'f(\n  a,\n  "T3CODE_TELEMETRY_ENABLED",\n);';
    expect(rewrite(call, telemetry)).toBe(call.replace("T3CODE", "L3CODE"));
    const statement = 'assert.equal(env.T3CODE_TELEMETRY_ENABLED, "false");';
    expect(rewrite(statement, telemetry)).toBe(statement.replace("T3CODE", "L3CODE"));
    const member = "interface A {\n  readonly relayManaged: boolean;\n}";
    expect(rewrite(member, web)).toBe(member);
    const multiLine = "const a = {\n  relayManaged: compute(\n    x,\n  ),\n};";
    expect(rewrite(multiLine, web)).toBe(multiLine);
    const continued = "const a = {\n  b: x ||\n  relayManaged: y,\n};";
    expect(rewrite(continued, web)).toBe(continued);
    const inTemplate = "const a = `{\n  relayManaged: false,\n}`;";
    expect(rewrite(inTemplate, web)).toBe(inTemplate);
  });

  it("keeps lines whose comma is in a comment or that hold more than one item", () => {
    const commented = "const a = {\n  relayManaged: true // yes,\n  && ready,\n};";
    expect(rewrite(commented, web)).toBe(commented);
    const twoProperties = "const a = {\n  relayManaged: false, keep: true,\n};";
    expect(rewrite(twoProperties, web)).toBe(twoProperties);
    const nestedCommas = "const a = {\n  relayManaged: pick(a, b),\n  keep: true,\n};";
    expect(rewrite(nestedCommas, web)).toBe("const a = {\n  keep: true,\n};");
  });

  it("keeps lines outside a rule's paths", () => {
    const legacy = "{\n  relayManaged: Schema.optionalKey(Schema.Literal(true)),\n}";
    expect(rewrite(legacy, "apps/mobile/src/connection/migration.ts")).toBe(legacy);
    const script = '{\n  T3CODE_TELEMETRY_ENABLED: "true",\n}';
    expect(rewrite(script, "scripts/dev-runner.test.ts")).toBe(script.replace("T3", "L3"));
  });

  it("deletes nothing after syntax the scanner cannot follow", () => {
    const broken = "const a = 'unterminated\nconst b = {\n  relayManaged: false,\n};";
    expect(rewrite(broken, web)).toBe(broken);
  });
});

describe("scanLines", () => {
  it("tracks strings, comments, templates and regex literals", () => {
    const text = [
      "const a = /[/{]/g; // {",
      "const b = `${'{'}",
      "{`;",
      "/* {",
      "*/ const c = [",
      "  x,",
      "];",
    ].join("\n");
    expect(scanLines(text).map((state) => [state.code, state.stack, state.prev])).toEqual([
      [true, "", ""],
      [true, "", ";"],
      [false, "", "'"],
      [true, "", ";"],
      [false, "", ";"],
      [true, "[", "["],
      [true, "[", ","],
      [true, "", ";"],
    ]);
  });
});

describe("imports of deleted paths", () => {
  const component = "apps/web/src/components/Example.tsx";
  it("drops import and export statements whose module is deleted", () => {
    const source = [
      'import { a } from "~/cloud/publicConfig";',
      "import {",
      "  b,",
      "  type C,",
      '} from "../cloud/linkEnvironment.ts";',
      'import "./mcp/mcpGate";',
      'export * from "@l3tools/contracts/relay";',
      'import { d } from "~/state/server";',
      'import { e } from "@l3tools/contracts";',
      'import { f } from "./kept.ts";',
      "",
    ].join("\n");
    expect(rewrite(source, component)).toBe(
      [
        'import { d } from "~/state/server";',
        'import { e } from "@l3tools/contracts";',
        'import { f } from "./kept.ts";',
        "",
      ].join("\n"),
    );
  });

  it("keeps an adjacent declaration", () => {
    const source =
      'export interface Kept {}\nexport { a } from "~/cloud/publicConfig";\nconst k = 1;\n';
    expect(rewrite(source, component)).toBe("export interface Kept {}\nconst k = 1;\n");
  });

  it("drops a side-effect import at the end of the file without a newline", () => {
    expect(rewrite('import { k } from "./kept";\nimport "./mcp/mcpGate"', component)).toBe(
      'import { k } from "./kept";\n',
    );
  });

  it("drops multi-line re-exports, type-only statements, and keeps comments between them", () => {
    const source = [
      "// leading",
      "export {",
      "  a, // why",
      "  type B as C,",
      '} from "~/cloud/publicConfig";',
      "/* between */",
      'import type { D } from "~/cloud/publicConfig";',
      'import type E from "~/cloud/publicConfig";',
      'export type { F } from "~/cloud/publicConfig";',
      'export * as g from "~/cloud/publicConfig";',
      'import h, * as i from "~/cloud/publicConfig";',
      'import type from "~/cloud/publicConfig";',
      "// trailing",
      "",
    ].join("\n");
    expect(rewrite(source, component)).toBe("// leading\n/* between */\n// trailing\n");
  });

  it("keeps statements it does not recognise or that are not at the top level", () => {
    const source = [
      'import data from "~/cloud/data.json" with { type: "json" };',
      'import { a } from "~/cloud/publicConfig"; export const b = a;',
      "const fixture = `",
      'import { c } from "~/cloud/publicConfig";',
      "`;",
      "/*",
      'import { d } from "~/cloud/publicConfig";',
      "*/",
      "function f() {",
      'import { e } from "~/cloud/publicConfig";',
      "}",
      "",
    ].join("\n");
    expect(rewrite(source, component)).toBe(source);
  });

  it("keeps a statement followed by an import attributes clause on a later line", () => {
    const source = [
      'import data from "~/cloud/data.json"',
      '  with { type: "json" };',
      'import other from "~/cloud/data.json"',
      "/* note */ assert {",
      '  type: "json",',
      "};",
      'import { k } from "./kept";',
      "",
    ].join("\n");
    expect(rewrite(source, component)).toBe(source);
    expect(rewrite('import { a } from "~/cloud/publicConfig"\nconst withX = 1;\n', component)).toBe(
      "const withX = 1;\n",
    );
  });

  it("keeps import-looking text inside JSX", () => {
    const source = [
      "const doc = <pre>",
      'import { a } from "~/cloud/publicConfig";',
      "import {",
      "  b,",
      '} from "~/cloud/publicConfig";',
      "</pre>;",
      "const unbalanced = (<p>",
      ":)",
      'import { c } from "~/cloud/publicConfig";',
      "</p>);",
      "",
    ].join("\n");
    expect(rewrite(source, component)).toBe(source);
  });

  it("applies the web alias only inside apps/web", () => {
    const source = 'import { a } from "~/cloud/publicConfig";\n';
    expect(rewrite(source, "apps/mobile/src/x.ts")).toBe(source);
  });
});

describe("domain check", () => {
  it("reports T3 domains outside the allowlist and leaves them unchanged", () => {
    const result = codemod.rewriteContent(
      "apps/web/src/x.ts",
      'const url = "https://app.t3.codes";',
    );
    expect(result.domainErrors).toEqual([
      'apps/web/src/x.ts:1:const url = "https://app.t3.codes";',
    ]);
    expect(result.text).toBe('const url = "https://app.t3.codes";');
  });

  it("accepts allowlisted lines and ignores look-alikes", () => {
    expect(
      codemod.rewriteContent("scripts/rebrand/fixture.md", "see t3.codes").domainErrors,
    ).toEqual([]);
    expect(
      allowlist.some((pattern) =>
        pattern.test(
          'apps/server/src/readAloud.ts:3:const releases = "https://github.com/pingdotgg/audio.cpp/releases";',
        ),
      ),
    ).toBe(true);
    expect(allowlist.some((pattern) => pattern.test("apps/x.ts:1:pingdotgg/audioXcpp"))).toBe(
      false,
    );
    const lookalikes = codemod.rewriteContent("apps/x.ts", "run-t3.sh com.t3tools.composer");
    expect(lookalikes.domainErrors).toEqual([]);
    expect(lookalikes.text).toBe("run-l3.sh com.l3tools.composer");
  });
});

describe("cli", () => {
  it("rewrites a repo, moves paths, and a second run changes nothing", () => {
    const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "l3-codemod-"));
    const write = (path: string, text: string) => {
      NodeFS.mkdirSync(NodePath.join(root, NodePath.dirname(path)), { recursive: true });
      NodeFS.writeFileSync(NodePath.join(root, path), text);
    };
    for (const file of ["rules.json", "allowlist.txt"]) {
      write(
        `scripts/rebrand/${file}`,
        NodeFS.readFileSync(NodePath.join(import.meta.dirname, file), "utf8"),
      );
    }
    write("modules/t3-terminal/T3Terminal.ts", "export const T3_NAME = 'T3 Code';\n");
    write("image.bin", "t3\0code");
    write(
      "apps/web/src/components/clerk/T3ConnectUserProfilePage.tsx",
      "fetch('https://t3.codes')\n",
    );
    write("infra/relay/src/worker.ts", "export {};\n");
    const git = (...args: Array<string>) =>
      NodeChildProcess.execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "upstream");
    const script = NodePath.join(import.meta.dirname, "l3-codemod.ts");
    const run = (...args: Array<string>) =>
      NodeChildProcess.spawnSync(process.execPath, [script, ...args], {
        cwd: root,
        encoding: "utf8",
      });

    expect(run().status).toBe(0);
    expect(
      NodeFS.readFileSync(NodePath.join(root, "modules/l3-terminal/L3Terminal.ts"), "utf8"),
    ).toBe("export const L3_NAME = 'L3 Code';\n");
    expect(NodeFS.existsSync(NodePath.join(root, "modules/t3-terminal"))).toBe(false);
    expect(NodeFS.readFileSync(NodePath.join(root, "image.bin"), "utf8")).toBe("t3\0code");
    // Deleted after the rename to their L3 path, and their T3 domains are not reported.
    expect(NodeFS.existsSync(NodePath.join(root, "apps"))).toBe(false);
    expect(NodeFS.existsSync(NodePath.join(root, "infra"))).toBe(false);
    expect(git("ls-files", "apps", "infra")).toBe("");
    expect(run("--check").status).toBe(0);

    write("leak.ts", "fetch('https://relay.t3.codes')\n");
    git("add", "leak.ts");
    expect(run().status).toBe(1);
    expect(run("--allow-domains").status).toBe(0);
    expect(NodeFS.readFileSync(NodePath.join(root, "leak.ts"), "utf8")).toBe(
      "fetch('https://relay.t3.codes')\n",
    );
    NodeFS.rmSync(root, { recursive: true, force: true });
  });
});

describe("rekeyCatalog", () => {
  it("moves each renamed translation to the new English hash", () => {
    const result = rekeyCatalog({
      oldEnglish: {
        keep: "Save",
        old1: "T3 Code failed",
        old2: ["Open ", ["name"], " in T3 Code"],
      },
      newEnglish: {
        keep: "Save",
        new1: "L3 Code failed",
        new2: ["Open ", ["name"], " in L3 Code"],
      },
      oldLocale: {
        keep: "Speichern",
        old1: "T3 Code ist fehlgeschlagen",
        old2: [["name"], " in T3 Code öffnen"],
      },
      newLocale: {
        keep: "Speichern",
        new1: "L3 Code failed",
        new2: ["Open ", ["name"], " in L3 Code"],
      },
      rename: (text) => rewrite(text),
    });
    expect(result.locale).toEqual({
      keep: "Speichern",
      new1: "L3 Code ist fehlgeschlagen",
      new2: [["name"], " in L3 Code öffnen"],
    });
    expect(result.carried).toBe(2);
    expect(result.unmatched).toEqual([]);
  });

  it("reports new keys with no old translation", () => {
    const result = rekeyCatalog({
      oldEnglish: {},
      newEnglish: { fresh: "New text" },
      oldLocale: {},
      newLocale: { fresh: "New text" },
      rename: (text) => text,
    });
    expect(result.unmatched).toEqual(["fresh"]);
  });
});
