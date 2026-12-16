#!/usr/bin/env node
// Run from the assembled tree root after dependencies are installed.
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { loadCodemod, rekeyCatalog } from "../rebrand/l3-codemod.ts";

type Catalog = Record<string, unknown>;

const APPS = ["apps/web", "apps/mobile", "apps/desktop"];

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

const isSeed = (english: Catalog, locale: Catalog, key: string) =>
  !Object.hasOwn(locale, key) || same(locale[key], english[key]);

// Three-way merge per key: upstream `locale` (theirs), main `overlay` (ours), `previous` (base).
// A side that changed from base beats one that did not, even when it now holds the English seed.
// Without a deciding base, a seeded or missing side yields. Both changed: main wins, key in conflicts.
export const overlayCatalog = (input: {
  readonly english: Catalog;
  readonly locale: Catalog;
  readonly overlay: Catalog;
  readonly previous: Catalog;
}) => {
  const locale: Catalog = { ...input.locale };
  let overlaid = 0;
  const conflicts: Array<string> = [];
  const pick = (key: string): "ours" | "theirs" | "conflict" => {
    if (!Object.hasOwn(input.overlay, key)) return "theirs";
    const ours = input.overlay[key];
    const oursSeed = isSeed(input.english, input.overlay, key);
    if (!Object.hasOwn(locale, key)) return oursSeed ? "theirs" : "ours";
    const theirs = locale[key];
    if (same(ours, theirs)) return "theirs";
    const hasBase = Object.hasOwn(input.previous, key);
    if (hasBase && same(ours, input.previous[key])) return "theirs";
    if (hasBase && same(theirs, input.previous[key])) return "ours";
    if (isSeed(input.english, locale, key)) return "ours";
    if (oursSeed && !hasBase) return "theirs";
    return "conflict";
  };
  for (const key of Object.keys(input.english)) {
    const side = pick(key);
    if (side === "theirs") continue;
    if (side === "conflict") conflicts.push(key);
    locale[key] = input.overlay[key];
    overlaid += 1;
  }
  const seeded = Object.keys(input.english).filter((key) =>
    isSeed(input.english, locale, key),
  ).length;
  return { locale, overlaid, seeded, conflicts };
};

interface Snapshot {
  readonly english: Catalog;
  readonly locale: Catalog;
}

// Rekeys upstream, base and main onto the regenerated English, each from its own en.json, so a
// main correction follows its key when the hash moves. Main's English is already L3 text: no rename.
export const deriveLocale = (input: {
  readonly english: Catalog;
  readonly generated: Catalog;
  readonly base: Snapshot;
  readonly previous: Snapshot;
  readonly main: Snapshot;
  readonly rename: (text: string) => string;
}) => {
  const rekey = (side: Snapshot, newLocale: Catalog, rename: (text: string) => string) =>
    rekeyCatalog({
      oldEnglish: side.english,
      newEnglish: input.english,
      oldLocale: side.locale,
      newLocale,
      rename,
    });
  const upstream = rekey(input.base, input.generated, input.rename);
  const result = overlayCatalog({
    english: input.english,
    locale: upstream.locale,
    overlay: rekey(input.main, input.main.locale, (text) => text).locale,
    previous: rekey(input.previous, input.previous.locale, input.rename).locale,
  });
  return { ...result, carried: upstream.carried };
};

class DeriveCommandError extends Schema.TaggedError<
  DeriveCommandError,
  { readonly brand: unique symbol }
>()("DeriveCommandError", {
  command: Schema.String,
  cwd: Schema.String,
  exitCode: Schema.Number,
  stderr: Schema.String,
}) {
  override get message(): string {
    return `${this.command} failed in ${this.cwd} (exit ${this.exitCode}) ${this.stderr.trim()}`;
  }
}

class DeriveCodemodError extends Schema.TaggedError<
  DeriveCodemodError,
  { readonly brand: unique symbol }
>()("DeriveCodemodError", {
  root: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Unable to load the rebrand rules from ${this.root}`;
  }
}

const CatalogJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown), {
  space: 2,
});
const decodeCatalog = Schema.decodeUnknownEffect(CatalogJson);
const encodeCatalog = Schema.encodeEffect(CatalogJson);

const git = Effect.fn("i18nDerive.git")(function* (cwd: string, args: Array<string>) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(ChildProcess.make("git", args, { cwd, stdin: "ignore" }));
  const [stdout, stderr, exitCode] = yield* Effect.all(
    [
      Stream.mkString(Stream.decodeText(child.stdout)),
      Stream.mkString(Stream.decodeText(child.stderr)),
      child.exitCode,
    ],
    { concurrency: "unbounded" },
  );
  if (exitCode !== 0) {
    return yield* new DeriveCommandError({
      command: `git ${args.join(" ")}`,
      cwd,
      exitCode,
      stderr,
    });
  }
  return stdout;
}, Effect.scoped);

export const deriveCatalogs = Effect.fn("i18nDerive.deriveCatalogs")(function* (input: {
  readonly root: string;
  readonly base: string;
  readonly previous: string;
  readonly overlay: string;
  readonly conflictsFile?: string | undefined;
  readonly skipGenerate: boolean;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const root = path.resolve(input.root);
  const resolve = (rev: string) =>
    git(root, ["rev-parse", "--verify", "--end-of-options", `${rev}^{commit}`]).pipe(
      Effect.map((stdout) => stdout.trim()),
    );
  const base = yield* resolve(input.base);
  const previous = yield* resolve(input.previous);
  const overlay = yield* resolve(input.overlay);

  const runVp = Effect.fn("i18nDerive.runVp")(function* (cwd: string, args: Array<string>) {
    const exitCode = yield* spawner.exitCode(
      ChildProcess.make("vp", args, {
        cwd,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      }),
    );
    if (exitCode !== 0) {
      return yield* new DeriveCommandError({
        command: `vp ${args.join(" ")}`,
        cwd,
        exitCode,
        stderr: "",
      });
    }
  });

  if (!input.skipGenerate) {
    for (const app of APPS) {
      yield* Console.log(`${app}: vp run i18n:generate`);
      yield* runVp(path.join(root, app), ["run", "i18n:generate"]);
    }
  }

  const codemod = yield* Effect.try({
    try: () => loadCodemod(root),
    catch: (cause) => new DeriveCodemodError({ root, cause }),
  });
  const show = Effect.fn("i18nDerive.show")(function* (sha: string, relative: string) {
    const entry = yield* git(root, ["--literal-pathspecs", "ls-tree", "-z", sha, "--", relative]);
    if (entry.length === 0) return {};
    return yield* git(root, ["show", `${sha}:${relative}`]).pipe(Effect.flatMap(decodeCatalog));
  });
  const read = (relative: string) =>
    fs.readFileString(path.join(root, relative)).pipe(Effect.flatMap(decodeCatalog));

  const conflicts: Array<string> = [];
  for (const app of APPS) {
    const directory = `${app}/src/i18n/translations`;
    const englishPath = `${directory}/en.json`;
    const english = yield* read(englishPath);
    const baseEnglish = yield* show(base, englishPath);
    const previousEnglish = yield* show(previous, englishPath);
    const overlayEnglish = yield* show(overlay, englishPath);
    const names = yield* fs.readDirectory(path.join(root, directory));
    for (const name of names) {
      if (!name.endsWith(".json") || name === "en.json") continue;
      const relative = `${directory}/${name}`;
      const result = deriveLocale({
        english,
        generated: yield* read(relative),
        base: { english: baseEnglish, locale: yield* show(base, relative) },
        previous: { english: previousEnglish, locale: yield* show(previous, relative) },
        main: { english: overlayEnglish, locale: yield* show(overlay, relative) },
        rename: (text) => codemod.rewriteContent(relative, text).text,
      });
      for (const key of result.conflicts) {
        conflicts.push(`${relative} ${key}`);
        yield* Console.log(`${relative}: conflict on ${key}; kept main's translation`);
      }
      const serialized = yield* encodeCatalog(result.locale);
      yield* fs.writeFileString(path.join(root, relative), `${serialized}\n`);
      yield* Console.log(
        `${relative}: ${result.carried} carried, ${result.overlaid} from main (${result.conflicts.length} conflicts), ${result.seeded} still seeded`,
      );
    }
  }
  yield* runVp(root, ["fmt", ...APPS.map((app) => `${app}/src/i18n/translations`)]);
  if (input.conflictsFile !== undefined) {
    yield* fs.writeFileString(input.conflictsFile, conflicts.map((line) => `${line}\n`).join(""));
  }
});

const command = Command.make(
  "i18n-derive",
  {
    base: Flag.String("base").pipe(
      Flag.withSchema(Schema.NonEmptyString),
      Flag.withDescription("New codemod commit whose catalogs are keyed by the upstream English."),
    ),
    previous: Flag.String("previous").pipe(
      Flag.withSchema(Schema.NonEmptyString),
      Flag.withDescription("Stack's previous codemod commit, used as the per-key merge base."),
    ),
    overlay: Flag.String("overlay").pipe(
      Flag.withSchema(Schema.NonEmptyString),
      Flag.withDescription("L3 base ref that supplies fork translations and corrections."),
    ),
    conflicts: Flag.String("conflicts").pipe(
      Flag.withDescription("Write the catalog path and key for each conflicting translation."),
      Flag.optional,
    ),
    root: Flag.String("root").pipe(
      Flag.withDescription("Assembled checkout directory."),
      Flag.withDefault("."),
    ),
    skipGenerate: Flag.Boolean("skip-generate").pipe(
      Flag.withDescription("Use the catalogs already generated in the assembled checkout."),
      Flag.withDefault(false),
    ),
  },
  ({ base, previous, overlay, conflicts, root, skipGenerate }) =>
    deriveCatalogs({
      base,
      previous,
      overlay,
      conflictsFile: Option.getOrUndefined(conflicts),
      root,
      skipGenerate,
    }),
).pipe(
  Command.withDescription("Regenerate assembled sync catalogs and restore their translations."),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
