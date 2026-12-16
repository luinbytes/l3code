#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- a one-shot repo codemod; synchronous Node APIs keep it small.
// Renames T3 Code to L3 Code across tracked files: contents first, then paths with `git mv`,
// then deletes the L3 paths rules.json lists under deletePaths with `git rm`.
// Usage: node scripts/rebrand/l3-codemod.ts [--check | --rekey-i18n [--base <rev>]] [--allow-domains] [--root <dir>]
//   --check       change nothing; exit 1 if a run would change anything.
//   --allow-domains  still leave T3 domains unchanged, but list them as warnings instead of
//                 failing; for pristine upstream trees, where the sync stack removes them.
//   --rekey-i18n  after `gt generate`, carry each locale's translation from the old English
//                 hash (catalogs at --base, default HEAD) to the hash of the renamed English.
// Exits 1 if a T3 domain appears on a line that allowlist.txt does not cover, unless --allow-domains.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

interface Rule {
  readonly id: number;
  readonly pattern: string;
  readonly replacement: string;
  readonly flags?: string;
  readonly fixtureOnly?: boolean;
}

export interface RulesFile {
  readonly boundary: string;
  readonly rules: ReadonlyArray<Rule>;
  readonly protect: ReadonlyArray<{
    readonly name: string;
    readonly pattern: string;
    readonly exceptFixtures?: boolean;
  }>;
  readonly fixtureRepoPaths: { readonly paths: ReadonlyArray<string> };
  readonly upstreamLinkLine: string;
  readonly upstreamRepo: string;
  readonly hashRun: {
    readonly pattern: string;
    readonly minDigits: number;
    readonly minUpper: number;
    readonly minLower: number;
    readonly minSegment: number;
  };
  readonly domains: ReadonlyArray<string>;
  readonly skipPaths: ReadonlyArray<string>;
  readonly skipContents: ReadonlyArray<string>;
  readonly importPathsOnly: ReadonlyArray<string>;
  readonly addedLinesOnly: ReadonlyArray<string>;
  readonly deletePaths: ReadonlyArray<string>;
  readonly dropImportsOfDeletedPaths: {
    readonly aliases: ReadonlyArray<{
      readonly prefix: string;
      readonly to: string;
      readonly paths?: string;
    }>;
  };
  readonly deleteLines: {
    readonly rules: ReadonlyArray<{ readonly pattern: string; readonly paths?: string }>;
  };
}

export interface Codemod {
  readonly rewriteContent: (
    path: string,
    text: string,
  ) => { readonly text: string; readonly domainErrors: ReadonlyArray<string> };
  readonly rewritePath: (path: string) => string;
  readonly skipsPath: (path: string) => boolean;
  readonly skipsContent: (path: string) => boolean;
  readonly deletesPath: (renamedPath: string) => boolean;
}

type Range = readonly [start: number, end: number];

const anyOf = (patterns: ReadonlyArray<string>) => patterns.map((source) => new RegExp(source));
const matchesAny = (patterns: ReadonlyArray<RegExp>, value: string) =>
  patterns.some((pattern) => pattern.test(value));

export const parseAllowlist = (text: string): ReadonlyArray<RegExp> =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => new RegExp(line));

interface LineState {
  /** The line starts in code, not in a string, comment, template or regex, and the scan is still in sync. */
  readonly code: boolean;
  /** Open brackets at the line start: ( [ $ (template ${), { (object or type literal) or b (any other brace). */
  readonly stack: string;
  /** The last significant character before the line. */
  readonly prev: string;
  /** The fewest brackets open at any point in the line. */
  minDepth: number;
  /** Commas in code at the line's starting depth. */
  commas: number;
  /** A `<` where an expression starts (JSX, a type assertion or a generic arrow) came earlier; JSX text is not followed. */
  readonly jsx: boolean;
}

const IDENTIFIER_CHAR = /[\w$]/;
const REGEX_AFTER = "([{,;:=!&|?+-*%<>~^";
const REGEX_AFTER_WORD =
  /^(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;
const LITERAL_BRACE_AFTER = "([{,=:?|&!<";
const LITERAL_BRACE_AFTER_WORD = /^(?:return|yield|await)$/;

/**
 * Scans JS/TS just far enough to know each line's starting context: strings, comments, templates,
 * regex literals and brackets. One state per line plus one for the end of the text. After anything
 * it cannot follow (an unterminated string, a mismatched bracket) every later line is not code.
 */
export const scanLines = (text: string): ReadonlyArray<LineState> => {
  const states: Array<LineState> = [
    { code: true, stack: "", prev: "", minDepth: 0, commas: 0, jsx: false },
  ];
  let mode: "code" | "line" | "block" | "'" | '"' | "`" | "regex" = "code";
  let stack = "";
  let prev = "";
  let word = "";
  let lost = false;
  let regexClass = false;
  let jsx = false;
  const newLine = () => {
    states.push({
      code: mode === "code" && !lost,
      stack,
      prev,
      minDepth: stack.length,
      commas: 0,
      jsx,
    });
  };
  // A backslash escape; an escaped newline still starts a new line.
  const escape = (index: number) => {
    if (text[index + 1] === "\n") newLine();
    return index + 1;
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\n") {
      if (mode === "line") mode = "code";
      else if (mode === "'" || mode === '"' || mode === "regex") lost = true;
      newLine();
      continue;
    }
    if (lost) continue;
    if (mode === "line") continue;
    if (mode === "block") {
      if (char === "*" && text[index + 1] === "/") {
        mode = "code";
        index += 1;
      }
      continue;
    }
    if (mode === "'" || mode === '"') {
      if (char === "\\") index = escape(index);
      else if (char === mode) [mode, prev, word] = ["code", char, ""];
      continue;
    }
    if (mode === "`") {
      if (char === "\\") index = escape(index);
      else if (char === "`") [mode, prev, word] = ["code", char, ""];
      else if (char === "$" && text[index + 1] === "{") {
        [mode, prev, word, stack] = ["code", "(", "", `${stack}$`];
        index += 1;
      }
      continue;
    }
    if (mode === "regex") {
      if (char === "\\") index = escape(index);
      else if (char === "[") regexClass = true;
      else if (char === "]") regexClass = false;
      else if (char === "/" && !regexClass) [mode, prev, word] = ["code", "a", ""];
      continue;
    }
    if (char === " " || char === "\t" || char === "\r") continue;
    const nextChar = text[index + 1];
    if (char === "/" && (nextChar === "/" || nextChar === "*")) {
      mode = nextChar === "/" ? "line" : "block";
      index += 1;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      mode = char;
      continue;
    }
    // `</` closes a JSX tag.
    const startsRegex =
      prev === "" ||
      REGEX_AFTER.includes(prev) ||
      (IDENTIFIER_CHAR.test(prev) && REGEX_AFTER_WORD.test(word));
    if (char === "/" && text[index - 1] !== "<" && startsRegex) {
      [mode, regexClass] = ["regex", false];
      continue;
    }
    if (char === "<" && startsRegex) jsx = true;
    if (char === "," && stack.length === states.at(-1)!.stack.length) states.at(-1)!.commas += 1;
    if (char === "(" || char === "[") stack += char;
    else if (char === "{") {
      const literal =
        (prev !== "" && LITERAL_BRACE_AFTER.includes(prev)) ||
        (IDENTIFIER_CHAR.test(prev) && LITERAL_BRACE_AFTER_WORD.test(word));
      stack += literal ? "{" : "b";
    } else if (char === ")" || char === "]" || char === "}") {
      const top = stack.at(-1);
      const matches =
        char === ")"
          ? top === "("
          : char === "]"
            ? top === "["
            : top !== undefined && "{b$".includes(top);
      if (!matches) {
        lost = true;
        continue;
      }
      stack = stack.slice(0, -1);
      const current = states.at(-1)!;
      current.minDepth = Math.min(current.minDepth, stack.length);
      if (top === "$") {
        mode = "`";
        continue;
      }
    }
    const continues = IDENTIFIER_CHAR.test(text[index - 1] ?? "");
    word = IDENTIFIER_CHAR.test(char) ? (continues ? word + char : char) : "";
    prev = char;
  }
  states.push({
    code: mode !== "block" && mode !== "`" && !lost,
    stack,
    prev,
    minDepth: stack.length,
    commas: 0,
    jsx,
  });
  return states;
};

/**
 * Exactly one whole object property or array element on one line: it starts in code right after `{`, `[` or `,`
 * inside an object or array literal, opens and closes nothing, and its only top-level comma is its last code token.
 */
const isListItem = (states: ReadonlyArray<LineState>, index: number) => {
  const start = states[index]!;
  const end = states[index + 1]!;
  return (
    start.code &&
    end.code &&
    start.stack === end.stack &&
    start.minDepth === start.stack.length &&
    /[{[]$/.test(start.stack) &&
    start.prev !== "" &&
    "{[,".includes(start.prev) &&
    start.commas === 1 &&
    end.prev === ","
  );
};

const GAP = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
const NAME = /(?:[A-Za-z_$][\w$]*|"[^"\n\\]*"|'[^'\n\\]*')/y;
const IDENTIFIER = /[A-Za-z_$][\w$]*/y;
const SPECIFIER = /(["'])([^"'\n\\]*)\1/y;
const STATEMENT_END = /[ \t]*(;?)[ \t]*(?:\/\/[^\n]*)?(?:\n|$)/y;

/**
 * Parses one complete `import … from "x"`, `import "x"`, `export … from "x"` or `export * from "x"`
 * statement starting at `start`, possibly over several lines. Returns its specifier and the offset
 * after its line, or undefined for any other syntax, including anything after it on its last line
 * and an import attributes clause (`with`/`assert`) on a later line.
 */
export const parseModuleStatement = (text: string, start: number) => {
  let index = start;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = index;
    const match = pattern.exec(text);
    if (match) index += match[0].length;
    return match;
  };
  const gap = () => take(GAP);
  const keyword = (name: string) => {
    if (!text.startsWith(name, index) || IDENTIFIER_CHAR.test(text[index + name.length] ?? "")) {
      return false;
    }
    index += name.length;
    return true;
  };
  const punctuation = (char: string) => {
    if (text[index] !== char) return false;
    index += 1;
    return true;
  };
  // { a, type B, c as d, "e" as f }
  const namedList = () => {
    if (!punctuation("{")) return false;
    for (;;) {
      gap();
      if (punctuation("}")) return true;
      if (!take(NAME)) return false;
      while (gap() && take(NAME));
      if (punctuation("}")) return true;
      if (!punctuation(",")) return false;
    }
  };
  const namespace = () =>
    punctuation("*") && (gap(), keyword("as")) && (gap(), take(IDENTIFIER) !== null);
  const fromClause = () => {
    gap();
    if (!keyword("from")) return undefined;
    gap();
    return take(SPECIFIER)?.[2];
  };
  const finish = (specifier: string | undefined) => {
    const terminator = specifier === undefined ? null : take(STATEMENT_END);
    if (specifier === undefined || !terminator) return undefined;
    const end = index;
    // Without `;` the statement may continue on a later line.
    if (terminator[1] === "") {
      gap();
      if (keyword("with") || keyword("assert")) return undefined;
    }
    return { specifier, end };
  };

  if (keyword("import")) {
    gap();
    const sideEffect = take(SPECIFIER);
    if (sideEffect) return finish(sideEffect[2]);
    const afterImport = index;
    // `type` is a modifier unless it is the default binding itself: `import type from "x"`.
    if (keyword("type")) {
      gap();
      if (keyword("from")) index = afterImport;
    }
    if (text[index] === "*") {
      if (!namespace()) return undefined;
    } else if (text[index] === "{") {
      if (!namedList()) return undefined;
    } else {
      if (!take(IDENTIFIER)) return undefined;
      gap();
      if (punctuation(",")) {
        gap();
        if (!(text[index] === "*" ? namespace() : namedList())) return undefined;
      }
    }
    return finish(fromClause());
  }
  if (keyword("export")) {
    gap();
    if (keyword("type")) gap();
    if (punctuation("*")) {
      gap();
      if (keyword("as")) {
        gap();
        if (!take(NAME)) return undefined;
      }
    } else if (!namedList()) return undefined;
    return finish(fromClause());
  }
  return undefined;
};

export const createCodemod = (config: RulesFile, allowlist: ReadonlyArray<RegExp>): Codemod => {
  const rules = config.rules.map((rule) => ({
    ...rule,
    regex: new RegExp(rule.pattern.replaceAll("{B}", config.boundary), `g${rule.flags ?? ""}`),
    casePreserving: rule.flags?.includes("i") === true,
  }));
  const protect = config.protect.map((entry) => ({
    regex: new RegExp(entry.pattern, "g"),
    exceptFixtures: entry.exceptFixtures === true,
  }));
  const fixtureRepoPaths = anyOf(config.fixtureRepoPaths.paths);
  const domains = config.domains.map((source) => new RegExp(source, "g"));
  const upstreamLinkLine = new RegExp(config.upstreamLinkLine);
  const upstreamRepo = new RegExp(config.upstreamRepo.replaceAll("/", "\\/"), "gi");
  const hashRun = new RegExp(config.hashRun.pattern, "g");
  const skipPaths = anyOf(config.skipPaths);
  const skipContents = anyOf(config.skipContents);
  const importPathsOnly = anyOf(config.importPathsOnly);
  const addedLinesOnly = anyOf(config.addedLinesOnly);
  // An entry ending in "/" deletes everything under that directory, including files upstream adds later.
  const deleteDirectories = config.deletePaths.filter((entry) => entry.endsWith("/"));
  const deleteFiles = new Set(config.deletePaths.filter((entry) => !entry.endsWith("/")));
  const deleteLineRules = config.deleteLines.rules.map((rule) => ({
    line: new RegExp(rule.pattern),
    paths: new RegExp(rule.paths ?? ""),
  }));
  // Runs on the renamed text, so patterns use L3 spellings. Not length-preserving, so it runs last.
  // A matching line goes only when it is a whole object property or array element (see isListItem).
  const deleteLines = (path: string, text: string) => {
    const active = deleteLineRules.filter((rule) => rule.paths.test(path));
    if (active.length === 0) return text;
    const lines = text.split("\n");
    const matches = (line: string) => active.some((rule) => rule.line.test(line));
    if (!lines.some(matches)) return text;
    const states = scanLines(text);
    return lines.filter((line, index) => !(matches(line) && isListItem(states, index))).join("\n");
  };

  const count = (value: string, pattern: RegExp) => value.match(pattern)?.length ?? 0;
  const isHashLike = (run: string) =>
    run
      .split("/")
      .some(
        (segment) =>
          segment.length >= config.hashRun.minSegment &&
          count(segment, /[0-9]/g) >= config.hashRun.minDigits &&
          count(segment, /[A-Z]/g) >= config.hashRun.minUpper &&
          count(segment, /[a-z]/g) >= config.hashRun.minLower,
      );
  const copyCase = (from: string, to: string) =>
    Array.from(to, (char, index) =>
      from[index] === from[index]!.toUpperCase() ? char.toUpperCase() : char.toLowerCase(),
    ).join("");

  const rangesOf = (text: string, pattern: RegExp, offset = 0): Array<Range> =>
    Array.from(text.matchAll(pattern), (match) => [
      offset + match.index,
      offset + match.index + match[0].length,
    ]);

  // Everything outside the returned ranges is left alone.
  const editableRanges = (path: string, text: string): ReadonlyArray<Range> => {
    if (matchesAny(importPathsOnly, path)) {
      return rangesOf(text, /(?<=\bfrom\s*|\bimport\s*\(\s*|^import\s+)(["'])[^"'\n]*\1/gm);
    }
    if (matchesAny(addedLinesOnly, path)) {
      const ranges: Array<Range> = [];
      let offset = 0;
      for (const line of text.split("\n")) {
        if (line.startsWith("+") && !line.startsWith("+++")) {
          ranges.push([offset, offset + line.length]);
        }
        offset += line.length + 1;
      }
      return ranges;
    }
    return [[0, text.length]];
  };

  const lineStartOffsets = (text: string) => {
    const starts = [0];
    for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
      starts.push(index + 1);
    }
    return starts;
  };

  const protectedRanges = (path: string, text: string, domainErrors: Array<string>) => {
    // In fixture files the upstream repo stands for the fork's own repo, so its links and refs are renamed.
    const fixture = matchesAny(fixtureRepoPaths, path);
    const ranges: Array<Range> = [];
    for (const entry of protect) {
      if (!(fixture && entry.exceptFixtures)) ranges.push(...rangesOf(text, entry.regex));
    }
    for (const match of text.matchAll(hashRun)) {
      if (isHashLike(match[0])) ranges.push([match.index, match.index + match[0].length]);
    }
    const starts = lineStartOffsets(text);
    starts.forEach((start, index) => {
      const end = index + 1 < starts.length ? starts[index + 1]! - 1 : text.length;
      const line = text.slice(start, end);
      // Upstream PR, issue and commit links keep pointing at the upstream repo.
      if (!fixture && upstreamLinkLine.test(line)) {
        ranges.push(...rangesOf(line, upstreamRepo, start));
      }
      for (const pattern of domains) {
        const hits = rangesOf(line, pattern, start);
        if (hits.length === 0) continue;
        ranges.push(...hits);
        const grepLine = `${path}:${index + 1}:${line}`;
        if (!matchesAny(allowlist, grepLine)) domainErrors.push(grepLine);
      }
    });
    return ranges;
  };

  const overlaps = (ranges: ReadonlyArray<Range>, start: number, end: number) =>
    ranges.some(([from, to]) => start < to && end > from);
  const inside = (ranges: ReadonlyArray<Range>, start: number, end: number) =>
    ranges.some(([from, to]) => start >= from && end <= to);

  const applyRules = (
    text: string,
    editable: ReadonlyArray<Range>,
    blocked: ReadonlyArray<Range>,
    fixture: boolean,
  ) => {
    let result = text;
    for (const rule of rules) {
      if (rule.fixtureOnly === true && !fixture) continue;
      result = result.replace(rule.regex, (match: string, ...rest: Array<unknown>) => {
        const offset = rest.find((value) => typeof value === "number") as number;
        const end = offset + match.length;
        if (!inside(editable, offset, end) || overlaps(blocked, offset, end)) return match;
        const groups = rest.slice(0, rest.indexOf(offset)) as Array<string | undefined>;
        const substituted = rule.replacement.replace(/\$(\d)/g, (_, digit: string) =>
          String(groups[Number(digit) - 1] ?? ""),
        );
        const replaced = rule.casePreserving ? copyCase(match, substituted) : substituted;
        if (replaced.length !== match.length) {
          throw new Error(`rule ${rule.id} changed the length of "${match}"`);
        }
        return replaced;
      });
    }
    return result;
  };

  const deletesPath = (renamedPath: string) =>
    deleteFiles.has(renamedPath) ||
    deleteDirectories.some((directory) => renamedPath.startsWith(directory));
  const MODULE_SUFFIXES = ["", ".ts", ".tsx", ".mts", ".js", ".mjs", "/index.ts", "/index.tsx"];
  const importAliases = config.dropImportsOfDeletedPaths.aliases.map((alias) => ({
    ...alias,
    paths: new RegExp(alias.paths ?? ""),
  }));
  // Whole import/export-from statements, single or multi-line, whose target the deletion pass removes.
  // Specifiers that are neither relative nor a listed alias are kept, as is any statement parseModuleStatement rejects.
  // Only statements at column 0 outside brackets, templates and comments, before any JSX, are considered.
  const dropDeletedImports = (renamedPath: string, text: string) => {
    if (!/\.[cm]?[jt]sx?$/.test(renamedPath)) return text;
    const directory = NodePath.posix.dirname(renamedPath);
    const resolve = (specifier: string) => {
      if (specifier.startsWith("./") || specifier.startsWith("../")) {
        return NodePath.posix.join(directory, specifier);
      }
      const alias = importAliases.find(
        (entry) => specifier.startsWith(entry.prefix) && entry.paths.test(renamedPath),
      );
      return alias && alias.to + specifier.slice(alias.prefix.length);
    };
    const isDeleted = (specifier: string) => {
      const target = resolve(specifier);
      return target !== undefined && MODULE_SUFFIXES.some((suffix) => deletesPath(target + suffix));
    };
    const candidates = text.matchAll(/\b(?:from|import)\s*(["'])([^"'\n]+)\1/g);
    if (!Array.from(candidates).some((match) => isDeleted(match[2]!))) return text;
    const states = scanLines(text);
    let result = "";
    let kept = 0;
    let start = 0;
    for (let line = 0; start < text.length; line += 1) {
      const next = text.indexOf("\n", start) + 1 || text.length;
      const state = states[line]!;
      if (start >= kept && state.code && state.stack === "" && !state.jsx) {
        const statement = parseModuleStatement(text, start);
        if (statement !== undefined && isDeleted(statement.specifier)) {
          result += text.slice(kept, start);
          kept = statement.end;
        }
      }
      start = next;
    }
    return result + text.slice(kept);
  };

  const rewritePath = (path: string) =>
    matchesAny(skipPaths, path)
      ? path
      : applyRules(path, [[0, path.length]], protectedRanges(path, path, []), false);

  return {
    skipsPath: (path) => matchesAny(skipPaths, path),
    skipsContent: (path) => matchesAny(skipPaths, path) || matchesAny(skipContents, path),
    deletesPath,
    rewriteContent: (path, text) => {
      const domainErrors: Array<string> = [];
      const blocked = protectedRanges(path, text, domainErrors);
      const fixture = matchesAny(fixtureRepoPaths, path);
      const renamed = applyRules(text, editableRanges(path, text), blocked, fixture);
      if (matchesAny(importPathsOnly, path)) return { text: renamed, domainErrors };
      const renamedPath = rewritePath(path);
      return {
        text: dropDeletedImports(renamedPath, deleteLines(renamedPath, renamed)),
        domainErrors,
      };
    },
    rewritePath,
  };
};

// Lines of before that after no longer has; positional comparison would overcount once lines are deleted.
const changedLineCount = (before: string, after: string) => {
  const remaining = new Map<string, number>();
  for (const line of after.split("\n")) remaining.set(line, (remaining.get(line) ?? 0) + 1);
  return before.split("\n").filter((line) => {
    const left = remaining.get(line) ?? 0;
    remaining.set(line, left - 1);
    return left <= 0;
  }).length;
};

export const loadCodemod = (root: string) => {
  const here = NodePath.join(root, "scripts/rebrand");
  const config = JSON.parse(NodeFS.readFileSync(NodePath.join(here, "rules.json"), "utf8"));
  const allowlist = parseAllowlist(
    NodeFS.readFileSync(NodePath.join(here, "allowlist.txt"), "utf8"),
  );
  return createCodemod(config, allowlist);
};

type Catalog = Record<string, unknown>;

const I18N_CATALOG_DIRECTORIES = [
  "apps/web/src/i18n/translations",
  "apps/mobile/src/i18n/translations",
  "apps/desktop/src/i18n/translations",
];

/**
 * GT keys catalogs by a hash of the English text, so renaming the English orphans every
 * translation. Pairs old and new keys whose English matches once renamed, then moves the
 * old translation (renamed too) to the new key.
 */
export const rekeyCatalog = (input: {
  readonly oldEnglish: Catalog;
  readonly newEnglish: Catalog;
  readonly oldLocale: Catalog;
  readonly newLocale: Catalog;
  readonly rename: (text: string) => string;
}) => {
  const removed = new Map<string, Array<string>>();
  for (const [key, value] of Object.entries(input.oldEnglish)) {
    if (Object.hasOwn(input.newEnglish, key)) continue;
    const renamed = input.rename(JSON.stringify(value));
    removed.set(renamed, [...(removed.get(renamed) ?? []), key]);
  }
  const locale: Catalog = { ...input.newLocale };
  let carried = 0;
  const unmatched: Array<string> = [];
  for (const [key, value] of Object.entries(input.newEnglish)) {
    if (Object.hasOwn(input.oldEnglish, key)) continue;
    const oldKey = removed.get(JSON.stringify(value))?.shift();
    if (oldKey === undefined || !Object.hasOwn(input.oldLocale, oldKey)) {
      unmatched.push(key);
      continue;
    }
    locale[key] = JSON.parse(input.rename(JSON.stringify(input.oldLocale[oldKey])));
    carried += 1;
  }
  return { locale, carried, unmatched };
};

const rekeyI18n = (root: string, codemod: Codemod, base: string) => {
  const show = (path: string) =>
    JSON.parse(
      NodeChildProcess.execFileSync("git", ["show", `${base}:${path}`], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
      }),
    ) as Catalog;
  const read = (path: string) =>
    JSON.parse(NodeFS.readFileSync(NodePath.join(root, path), "utf8")) as Catalog;
  let failed = false;
  for (const directory of I18N_CATALOG_DIRECTORIES) {
    const english = `${directory}/en.json`;
    const oldEnglish = show(english);
    const newEnglish = read(english);
    const locales = NodeFS.readdirSync(NodePath.join(root, directory)).filter(
      (name) => name.endsWith(".json") && name !== "en.json",
    );
    for (const name of locales) {
      const path = `${directory}/${name}`;
      const result = rekeyCatalog({
        oldEnglish,
        newEnglish,
        oldLocale: show(path),
        newLocale: read(path),
        rename: (text) => codemod.rewriteContent(path, text).text,
      });
      NodeFS.writeFileSync(
        NodePath.join(root, path),
        `${JSON.stringify(result.locale, null, 2)}\n`,
      );
      console.log(`${path}: ${result.carried} translations re-keyed`);
      if (result.unmatched.length > 0) {
        failed = true;
        console.error(`  no old translation for: ${result.unmatched.join(", ")}`);
      }
    }
  }
  if (failed) process.exit(1);
};

const main = () => {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const rootIndex = args.indexOf("--root");
  const root = NodePath.resolve(rootIndex === -1 ? process.cwd() : args[rootIndex + 1]!);
  const codemod = loadCodemod(root);
  if (args.includes("--rekey-i18n")) {
    const baseIndex = args.indexOf("--base");
    return rekeyI18n(root, codemod, baseIndex === -1 ? "HEAD" : args[baseIndex + 1]!);
  }
  const git = (...gitArgs: Array<string>) =>
    NodeChildProcess.execFileSync("git", gitArgs, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });

  const tracked = git("ls-files", "-z").split("\0").filter(Boolean);
  // Deleted files get no content rewrite, move or domain check.
  const deletes = tracked.filter((path) => codemod.deletesPath(codemod.rewritePath(path)));
  const deleted = new Set(deletes);
  const files = tracked.filter((path) => !deleted.has(path));
  const writes: Array<{ path: string; text: string }> = [];
  const domainErrors: Array<string> = [];
  let changedLines = 0;
  for (const path of files) {
    if (codemod.skipsContent(path)) continue;
    const absolute = NodePath.join(root, path);
    const stat = NodeFS.lstatSync(absolute, { throwIfNoEntry: false });
    if (!stat?.isFile()) continue;
    const buffer = NodeFS.readFileSync(absolute);
    if (buffer.subarray(0, 8000).includes(0)) continue;
    const before = buffer.toString("utf8");
    const result = codemod.rewriteContent(path, before);
    domainErrors.push(...result.domainErrors);
    if (result.text !== before) {
      writes.push({ path, text: result.text });
      changedLines += changedLineCount(before, result.text);
    }
  }
  const moves = files
    .map((path) => ({ from: path, to: codemod.rewritePath(path) }))
    .filter((move) => move.from !== move.to);

  if (domainErrors.length > 0) {
    const allowDomains = args.includes("--allow-domains");
    console.error(`T3 domains outside allowlist.txt${allowDomains ? " (left unchanged)" : ""}:`);
    for (const line of domainErrors) console.error(`  ${line.slice(0, 240)}`);
    if (!allowDomains) process.exit(1);
  }
  console.log(
    `${writes.length} files, ${changedLines} lines rewritten; ${moves.length} paths moved; ${deletes.length} paths deleted.`,
  );
  if (check) {
    if (writes.length > 0 || moves.length > 0 || deletes.length > 0) {
      for (const write of writes.slice(0, 50)) console.log(`  content: ${write.path}`);
      for (const move of moves.slice(0, 50)) console.log(`  path: ${move.from} -> ${move.to}`);
      for (const path of deletes.slice(0, 50)) console.log(`  delete: ${path}`);
      process.exit(1);
    }
    return;
  }
  for (const write of writes) NodeFS.writeFileSync(NodePath.join(root, write.path), write.text);
  const oldDirectories = new Set<string>();
  for (const move of moves) {
    NodeFS.mkdirSync(NodePath.join(root, NodePath.dirname(move.to)), { recursive: true });
    git("mv", "--", move.from, move.to);
    oldDirectories.add(NodePath.dirname(move.from));
  }
  // Drop source directories the moves left empty, deepest first.
  const byDepth = [...oldDirectories].sort((a, b) => b.split("/").length - a.split("/").length);
  for (const directory of byDepth) {
    for (let current = directory; current !== "."; current = NodePath.dirname(current)) {
      const absolute = NodePath.join(root, current);
      if (!NodeFS.existsSync(absolute) || NodeFS.readdirSync(absolute).length > 0) break;
      NodeFS.rmdirSync(absolute);
    }
  }
  if (deletes.length > 0) {
    NodeChildProcess.execFileSync(
      "git",
      ["--literal-pathspecs", "rm", "-q", "--pathspec-from-file=-", "--pathspec-file-nul"],
      { cwd: root, input: `${deletes.join("\0")}\0` },
    );
  }
};

if (import.meta.main) main();
