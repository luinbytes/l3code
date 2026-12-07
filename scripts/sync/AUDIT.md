# L3 Code upstream sync audit

## Method

The audit covers the fork from `276d1ee5fa` through `main` at `fcbcec3d6b`. It classifies commits by their primary change and uses `27c43b6bcb` as the regenerated codemod commit. The builder maps pre-rename paths to L3 names, then assigns each remaining path in `partition.tsv` to the highest-numbered stack category among its non-merge touches. Paths touched only by merge resolution go to stack commit 1. The proof below returns an empty diff for `l3/stack` at `2d9cb09e50`.

The stack has since grown to 10 commits with `5c7015c070` (sync tooling) and `8eed5bf122` (this audit); later tooling fixes are folded on top.

```sh
git diff --no-renames --stat 2d9cb09e50 main -- . ':!pnpm-lock.yaml' ':(top,exclude,glob)apps/*/src/i18n/translations/*.json'
```

## Commit classification

The range contains 103 commits, including 58 non-merges and 45 merges. For a non-merge, the stack number identifies its category. The path partition determines where each surviving file lands. The sync regenerates the mechanical output of `3cc1209948` and carries its remaining changes in the stack. The install-summary fix `0ba604fcf1` belongs to category (a), and `scripts/install.sh` lands in stack commit 8 because updater commits also touched it.

Merge trees match the appropriate parent when one parent contains the other. For diverged parents, `git show --remerge-diff` identifies one merge with its own resolution. `96f8c2456a` resolves two web files that land in stack commit 8, `apps/web/src/components/chat/useSystemComposerBanners.tsx` and `apps/web/src/components/settings/SavedEnvironmentRows.tsx`, plus 22 derived catalogs. `848f7ce424` brings in the chosen fork point `276d1ee5fa` and contributes no upstream commits beyond that point.

<details>
<summary>All 103 fork commits</summary>

| Short SHA    | Subject                                                                              | Category                                                        |        Stack commit # |
| ------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------- | --------------------: |
| `0681fe0c1b` | feat: add an Improve prompt button to the composer                                   | c (Improve prompt)                                              |                     5 |
| `848f7ce424` | Merge remote-tracking branch 'upstream/main' into HEAD                               | merge (no own content)                                          |                   n/a |
| `3604b99d11` | chore(branding): add L3 Code mark and wordmark                                       | d (branding and assets)                                         |                     3 |
| `fb26a5be6f` | chore(branding): refine L3 mark and wordmark                                         | d (branding and assets)                                         |                     3 |
| `6afafcd8b4` | Merge task/l3-rebrand--logo: L3 Code mark and wordmark                               | merge (no own content)                                          |                   n/a |
| `ea9e4f033a` | docs(rebrand): add L3 Code rebrand plan and owner decisions                          | e (repo infra)                                                  |                     4 |
| `84c8210175` | chore(rebrand): remove T3 infrastructure and CI                                      | b (T3 service removals)                                         |                     2 |
| `e7b6516b7e` | Merge task/l3-rebrand--s1: remove T3 infrastructure and CI                           | merge (no own content)                                          |                   n/a |
| `328ef6dd87` | refactor(web): remove T3 cloud, sign-in and hosted mode                              | b (T3 service removals)                                         |                     2 |
| `a0eb19e327` | Merge task/l3-rebrand--s2: remove T3 cloud, sign-in and hosted mode from web         | merge (no own content)                                          |                   n/a |
| `22b807f97a` | refactor(desktop): remove T3 sign-in and passkeys                                    | b (T3 service removals)                                         |                     2 |
| `5a23224113` | Merge task/l3-rebrand--s4: remove T3 sign-in and passkeys from desktop               | merge (no own content)                                          |                   n/a |
| `e81305a973` | refactor(mobile): remove T3 cloud, sign-in and OTA updates                           | b (T3 service removals)                                         |                     2 |
| `530135ab7c` | Merge task/l3-rebrand--s3: remove T3 cloud, sign-in and OTA updates from mobile      | merge (no own content)                                          |                   n/a |
| `b07ad7ff2e` | refactor: remove T3 update channels and self-update                                  | b (T3 service removals)                                         |                     2 |
| `8daafc81ff` | refactor(client-runtime): remove T3 relay and cloud session                          | b (T3 service removals)                                         |                     2 |
| `ac972a8ec8` | Merge task/l3-rebrand--s5: remove T3 relay and cloud session from client-runtime     | merge (no own content)                                          |                   n/a |
| `96f8c2456a` | Merge task/l3-rebrand into task/l3-rebrand--u0                                       | merge (conflict resolution)                                     | 8 (and derived files) |
| `f56eae02fd` | Merge task/l3-rebrand--u0: remove T3 update channels and self-update                 | merge (no own content)                                          |                   n/a |
| `6d9d8b83ed` | refactor(contracts): remove relay, hosted links and cloud contracts                  | b (T3 service removals)                                         |                     2 |
| `db7105865c` | Merge task/l3-rebrand--s7: remove relay, hosted links and cloud contracts            | merge (no own content)                                          |                   n/a |
| `176338b1ca` | refactor(server): remove T3 analytics, relay and cloud link                          | b (T3 service removals)                                         |                     2 |
| `77812f5812` | Merge task/l3-rebrand--s6: remove T3 analytics, relay and cloud link from server     | merge (no own content)                                          |                   n/a |
| `de6133dfbe` | refactor: finish removing T3-hosted services                                         | b (T3 service removals)                                         |                     2 |
| `0804450de5` | Merge task/l3-rebrand--s67: finish removing T3-hosted services                       | merge (no own content)                                          |                   n/a |
| `1efd276cf4` | chore(rebrand): add L3 rename codemod                                                | e (repo infra)                                                  |                     4 |
| `3cc1209948` | chore(rebrand): rename T3 Code to L3 Code                                            | a (codemod output)                                              |           1 (residue) |
| `3db3ccc864` | Merge task/l3-rebrand--r1: rename T3 Code to L3 Code                                 | merge (no own content)                                          |                   n/a |
| `aa7a333d5c` | ci(release): publish stable L3 Code Linux builds                                     | e (repo infra)                                                  |                     4 |
| `a75452b202` | Merge task/l3-rebrand--u1: L3 release workflow and updater config                    | merge (no own content)                                          |                   n/a |
| `2df8e9c6ad` | docs: rebrand L3 Code guides, sites, and About                                       | d (branding and assets)                                         |                     3 |
| `2c7f425ae3` | Merge task/l3-rebrand--x1: rebrand docs, README, NOTICE and sites                    | merge (no own content)                                          |                   n/a |
| `ceee07ba06` | chore(mobile): use L3 Code app identity                                              | d (branding and assets)                                         |                     3 |
| `71aab17a0f` | Merge task/l3-rebrand--m1: L3 Code mobile identity                                   | merge (no own content)                                          |                   n/a |
| `dae3e7c536` | feat(branding): generate app icons from L3 masters                                   | d (branding and assets)                                         |                     3 |
| `595b98894e` | Merge task/l3-rebrand--a1: generate app icons from L3 masters                        | merge (no own content)                                          |                   n/a |
| `e22dc431c2` | fix: restore third-party assets and update metadata                                  | d (branding and assets)                                         |                     3 |
| `e3337a5bb2` | Merge task/l3-rebrand--f1: restore third-party assets and fix metadata               | merge (no own content)                                          |                   n/a |
| `36800dde41` | fix(branding): wire generated L3 icons into app entry points                         | d (branding and assets)                                         |                     3 |
| `1815162a5b` | Merge task/l3-rebrand--a2: wire generated L3 icons into app entry points             | merge (no own content)                                          |                   n/a |
| `75846849c7` | feat(server): choose L3's data home and add `l3 data`                                | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `340ff94e6d` | feat(desktop): ask where L3's data lives on first launch                             | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `4b579db8c6` | Merge task/l3-rebrand--d1: L3 data home and first-launch choice                      | merge (no own content)                                          |                   n/a |
| `8f4744ad18` | feat(push): send agent notifications directly to Expo                                | c (Expo push)                                                   |                     7 |
| `b653874176` | Merge task/l3-rebrand--p1: send agent notifications directly to Expo                 | merge (no own content)                                          |                   n/a |
| `5e2469d58a` | fix(rebrand): restore legacy project and browser settings                            | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `59fa672db0` | Merge task/l3-rebrand--fx1: fix V1 findings                                          | merge (no own content)                                          |                   n/a |
| `9389d59993` | fix(data): keep copied L3 data private and independent of T3                         | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `612fe79ec3` | fix(server): leave T3's settings keys and checkpoint refs to T3                      | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `77f9dc7a5f` | fix(cli): choose the data home before installing the service                         | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `f70a798a62` | fix(server): record the data mode only when T3 data is used in place                 | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `0ae10a813b` | Merge task/l3-rebrand--fx2a: fix data-home review findings                           | merge (no own content)                                          |                   n/a |
| `f8c0c55ad6` | fix(push): bind push registrations to their session                                  | c (Expo push)                                                   |                     7 |
| `5cc2193911` | fix(mobile): read the Expo push token only when it may have changed                  | c (Expo push)                                                   |                     7 |
| `2d480ec57c` | Merge task/l3-rebrand--fx2b: fix push review findings                                | merge (no own content)                                          |                   n/a |
| `a30b0e0f5d` | fix(rebrand): preserve legacy project and pairing data                               | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `3bc169fc5f` | Merge task/l3-rebrand--fx2c: legacy readers, pairing codes and stale copy            | merge (no own content)                                          |                   n/a |
| `fb5712291e` | fix(shared): serialize data-home choices and harden the T3 copy                      | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `29f5742d12` | fix(server): never delete T3 checkpoint refs outside in-place mode                   | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `9a8d4c0364` | fix(server): keep push registrations when forgetting the fork migration              | c (Expo push)                                                   |                     7 |
| `7c7d240735` | fix(server): keep push devices when Expo refuses a split request                     | c (Expo push)                                                   |                     7 |
| `a918f535df` | fix(server): keep T3's nested settings fields in place                               | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `bc5e18008c` | fix(mobile): register push with servers upgraded to support it                       | c (Expo push)                                                   |                     7 |
| `b927492e0f` | Merge task/l3-rebrand--fx3: fix round-2 review findings                              | merge (no own content)                                          |                   n/a |
| `ea9c25d4fb` | fix(server): delete checkpoint refs without following symbolic refs                  | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `d8a406ac8f` | fix(shared): keep concurrent data-home choices and refuse unsafe copies              | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `f7d6dc6a7c` | fix(server): keep in-place settings decodable when restoring upstream fields         | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `e4bd1dbaba` | fix(server): end migration waits on failure and tighten the fork-table proof         | c (data home, T3 in place, and legacy persisted-format readers) |                     6 |
| `8ee539df40` | Merge task/l3-rebrand--fx4: fix re-check findings                                    | merge (no own content)                                          |                   n/a |
| `57fb759d08` | ci: fetch source without submodule credential cleanup                                | e (repo infra)                                                  |                     4 |
| `ff66d9a12c` | Merge task/l3-rebrand--ci1: fix CI checkout of vendored gitlinks                     | merge (no own content)                                          |                   n/a |
| `cbb4d2031a` | ci(marketing): drop the test script now that the app has no tests                    | e (repo infra)                                                  |                     4 |
| `eb7410b7d0` | Merge task/l3-rebrand--ci2: drop empty marketing test script                         | merge (no own content)                                          |                   n/a |
| `60158c8318` | fix(github): align repository fixtures after rebrand                                 | a (codemod residue)                                             |                     1 |
| `dc4b09ef97` | Merge task/l3-rebrand--ci3: fix GitHub source-control test fixtures                  | merge (no own content)                                          |                   n/a |
| `0ba604fcf1` | fix(install): name the l3 command in the install summary                             | a (codemod residue)                                             |                     1 |
| `74ab64c8f8` | Merge task/l3-rebrand--ci4: name the l3 command in the install summary               | merge (no own content)                                          |                   n/a |
| `5dfdd67e03` | ci: install libsecret and test system deps                                           | e (repo infra)                                                  |                     4 |
| `8acf9a2882` | Merge task/l3-rebrand--ci5: install libsecret for CI tests                           | merge (no own content)                                          |                   n/a |
| `8655de019a` | Merge pull request #2 from luinbytes/task/l3-rebrand                                 | merge (no own content)                                          |                   n/a |
| `2dc9f048ff` | fix(desktop): only offer L3 releases from luinbytes/l3code                           | c (updater)                                                     |                     8 |
| `87ec2da275` | Merge task/l3-updater--up1: pin desktop update feed to luinbytes/l3code              | merge (no own content)                                          |                   n/a |
| `954ef5ee32` | feat(server): restore self-update from L3 GitHub releases                            | c (updater)                                                     |                     8 |
| `ba8b2aab9b` | Merge task/l3-updater--up2: restore server and CLI self-update from L3 releases      | merge (no own content)                                          |                   n/a |
| `3c0a847a99` | feat(client): restore L3 server update controls                                      | c (updater)                                                     |                     8 |
| `3af348a0d7` | Merge task/l3-updater--up3: restore update server controls in web and mobile         | merge (no own content)                                          |                   n/a |
| `1ad60e79c6` | feat(desktop): restore desktop update handoff and manual updates off Linux           | c (updater)                                                     |                     8 |
| `52687e2e96` | Merge task/l3-updater--up4: macOS manual updates and desktop-managed server handoff  | merge (no own content)                                          |                   n/a |
| `7e14d130b0` | fix(server): pin updates to the fork's GitHub releases and harden staging            | c (updater)                                                     |                     8 |
| `2bbe76a100` | Merge task/l3-updater--upf1: pin updater downloads and verify staged runtimes        | merge (no own content)                                          |                   n/a |
| `2d261a69dc` | fix(updates): restore the combined L3 update flow                                    | c (updater)                                                     |                     8 |
| `4cdee92f1a` | Merge task/l3-updater--upf2: harden desktop feed and restore update everything       | merge (no own content)                                          |                   n/a |
| `2805650473` | fix(server): stage runtime replacements and verify provenance before reuse           | c (updater)                                                     |                     8 |
| `9067506484` | Merge task/l3-updater--upf3: safe runtime staging and provenance checks              | merge (no own content)                                          |                   n/a |
| `1ff716802b` | fix(web): order desktop updates last and refresh stale offers                        | c (updater)                                                     |                     8 |
| `4ece03f2b8` | Merge task/l3-updater--upf4: update-all ordering, stale offer retry, sidebar refresh | merge (no own content)                                          |                   n/a |
| `1cdb056e50` | fix(server): recover interrupted runtime swaps and harden archive metadata           | c (updater)                                                     |                     8 |
| `425d8c4448` | Merge task/l3-updater--upf5: swap recovery and archive metadata hardening            | merge (no own content)                                          |                   n/a |
| `26309953bb` | fix(web): gate desktop restarts and settle rejected update offers                    | c (updater)                                                     |                     8 |
| `10a7ed3509` | Merge task/l3-updater--upf6: gate desktop restarts, settle rejected offers           | merge (no own content)                                          |                   n/a |
| `3983e5763b` | fix(server): list l3 update among feedback CLI commands                              | c (updater)                                                     |                     8 |
| `64f2c7dd36` | Merge task/l3-updater--ci1: list l3 update in feedback commands                      | merge (no own content)                                          |                   n/a |
| `fcbcec3d6b` | Merge pull request #3 from luinbytes/task/l3-updater                                 | merge (no own content)                                          |                   n/a |

</details>

## Tree diff by category

The counts come from `partition.tsv`. For each stack SHA, `git diff --no-renames --name-status <sha>^ <sha>` returns the same paths and statuses. The 1,461 paths are unique. Every path has a non-merge touch.

| Stack commit # | SHA          | Paths |   A |   M |   D | Top-level areas                                                                                                                                                                                                                   |
| -------------: | ------------ | ----: | --: | --: | --: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|              1 | `f5e62b03e2` |    32 |   1 |  31 |   0 | `apps`, `packages`                                                                                                                                                                                                                |
|              2 | `d397d16c87` |   938 |   2 | 381 | 555 | `.coderabbit.config.ts`, `.env.example`, `.github`, `.macroscope`, `.task-cache.json`, `apps`, `docs`, `infra`, `l3.json`, `package.json`, `packages`, `packaging`, `patches`, `pnpm-workspace.yaml`, `scripts`, `vite.config.ts` |
|              3 | `1b8bfdf270` |   211 |  32 | 157 |  22 | `.github`, `AGENTS.md`, `CONTRIBUTING.md`, `NOTICE`, `README.md`, `SECURITY.md`, `TRADEMARK.md`, `apps`, `assets`, `branding`, `docs`, `scripts`                                                                                  |
|              4 | `9e6c28686a` |    19 |   4 |  10 |   5 | `.github`, `apps`, `packages`, `scripts`                                                                                                                                                                                          |
|              5 | `67359e591d` |    48 |   8 |  40 |   0 | `apps`, `docs`, `packages`                                                                                                                                                                                                        |
|              6 | `c5d094849e` |    97 |  10 |  87 |   0 | `.agents`, `.devcontainer`, `apps`, `docs`, `evals`, `oxlint-plugin-l3code`, `packages`, `scripts`                                                                                                                                |
|              7 | `57a2c8b6fd` |    29 |  12 |  17 |   0 | `apps`, `knip.jsonc`, `packages`                                                                                                                                                                                                  |
|              8 | `2d9cb09e50` |    87 |   9 |  77 |   1 | `apps`, `docs`, `packages`, `scripts`                                                                                                                                                                                             |
|          Total |              |  1461 |  78 | 800 | 583 |                                                                                                                                                                                                                                   |

### What each stack commit carries

1. **Codemod residue.** Repository fixtures, dual-format readers, two terminal snapshot magic constants, manifest key ordering, and the Ghostty WASM export rename.
2. **T3 service removals.** Relay, hosted web, cloud accounts, Clerk and passkeys, analytics, mobile OTA updates, T3 update channels, and the associated release and deployment infrastructure.
3. **Branding.** Logo masters, app icons and their entry points, mobile identity, public docs and sites, and the fork notice.
4. **Repo infrastructure.** The rebrand rules and plan, fork CI, and Linux release workflow. Later compatibility changes put `DECISIONS.md` and the codemod tests in stack commit 6.
5. **Improve prompt.** Web and mobile composer controls, the shared client operation, and the server prompt-improvement handler.
6. **Data home and legacy readers.** First-launch data choice and `l3 data`, safe copy and in-place handling, and readers for existing T3 settings, projects, pairing data, and persisted formats.
7. **Expo push.** Direct Expo delivery, mobile token registration, session-bound registrations, and retry handling.
8. **Updater.** Fork-only release discovery, server staging and swap recovery, desktop handoff and manual updates, and update controls in web and mobile.

<details>
<summary>All 32 paths in stack commit 1</summary>

Each row describes the remaining change in `git diff 27c43b6bcb main -- <path>`.

| Path                                                                                             | Why the codemod leaves the change                                                                                                 |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/modules/l3-terminal/android/src/main/cpp/l3_terminal_jni.cpp`                       | The snapshot magic is a hexadecimal value. The rename rules only update its text label.                                           |
| `apps/mobile/modules/l3-terminal/android/src/main/java/expo/modules/l3terminal/TerminalFrame.kt` | The decoder's matching snapshot magic is also a hexadecimal value.                                                                |
| `apps/mobile/src/features/prompt-links/prompt-link-model.test.ts`                                | The owner and repository are separate fields. The repository rule matches the joined slug.                                        |
| `apps/mobile/src/lib/enrichedLinkPresentation.ts`                                                | Stored thread links need a character class for both schemes. The rename rules only substitute the prefix.                         |
| `apps/mobile/src/native/SelectableMarkdownText.tsx`                                              | Detecting legacy citations requires a dual-scheme regex in place of the literal substring check.                                  |
| `apps/server/src/mcp/toolkits/pullRequests/handlers.test.ts`                                     | The rules protect upstream pull request URLs, including fixture URLs.                                                             |
| `apps/server/src/orchestration-v2/ProjectionStore.test.ts`                                       | The rules protect the upstream issue-style reference in the watch task ID.                                                        |
| `apps/server/src/orchestration-v2/ProjectionStore.ts`                                            | The search over stored output needs a second key in both the prefilter and SQL predicate.                                         |
| `apps/server/src/orchestration-v2/WireProjection.ts`                                             | The projection needs a fallback for the legacy MCP app output key.                                                                |
| `apps/server/src/orchestration-v2/runtimeLayer.test.ts`                                          | The rules protect upstream issue-style references and pull request URLs.                                                          |
| `apps/server/src/persistence/Migrations/081_ProjectionMessageSearchText.ts`                      | Migration rewrites are limited to imports. The SQL matches both citation schemes.                                                 |
| `apps/server/src/persistence/Migrations/095_TurnItemInlineWorkOutput.ts`                         | Migration rewrites are limited to imports. The SQL adds a match for `l3McpApp` alongside `t3McpApp`.                              |
| `apps/web/src/components/CommandPalette.logic.test.ts`                                           | The rules protect upstream issue-style references in the fixtures.                                                                |
| `apps/web/src/components/ReopenClosedViewShortcut.browser.test.tsx`                              | The rules protect the upstream issue-style reference embedded in the fixture ID.                                                  |
| `apps/web/src/terminal/ghostty/vendor/ghostty-write-pty.wasm`                                    | The codemod skips binaries. This WASM export changes from `t3_write_pty` to `l3_write_pty`.                                       |
| `apps/web/src/themePalette.ts`                                                                   | The web theme lookup needs an explicit merge of the legacy aliases.                                                               |
| `packages/client-runtime/src/changeRequestLinks.test.ts`                                         | The fixture has a standalone owner field. The repository rule matches the joined slug.                                            |
| `packages/client-runtime/src/promptLinks.test.ts`                                                | The fixture passes the owner separately from the repository name.                                                                 |
| `packages/client-runtime/src/state/filesystem.test.ts`                                           | The completion query `tcd` changes to `lcd`. The rules do not match that abbreviation.                                            |
| `packages/client-runtime/src/threadPullRequests.test.ts`                                         | The rules protect upstream issue-style references and pull request URLs in the fixtures.                                          |
| `packages/provider-acp-registry/package.json`                                                    | The rename preserves key order. The manifest sorts `@l3tools/*` before `@noble/hashes`.                                           |
| `packages/provider-muse/package.json`                                                            | The rename preserves key order. The manifest sorts `@l3tools/*` before `@muse-code/sdk`.                                          |
| `packages/provider-opencode/package.json`                                                        | The rename preserves key order. The manifest sorts `@l3tools/*` before the OpenCode dependencies.                                 |
| `packages/shared/src/assistantCitations.ts`                                                      | Stored citations need both a dual-scheme matcher and normalization before parsing.                                                |
| `packages/shared/src/l3McpToolPresentation.ts`                                                   | Stored tool names need normalization before label resolution.                                                                     |
| `packages/shared/src/legacyT3.test.ts`                                                           | The codemod skips this compatibility test file. Its fixtures exercise both spellings.                                             |
| `packages/shared/src/markdownHast.ts`                                                            | The sanitizer needs explicit allowances for legacy link and image protocols.                                                      |
| `packages/shared/src/themePalettes.ts`                                                           | The reserved theme IDs need the keys of the legacy alias map.                                                                     |
| `packages/shared/src/toolOutput.ts`                                                              | Compacting stored output needs a fallback lookup for the legacy MCP app key.                                                      |
| `packages/source-control-github/src/server/GitHubAppSignIn.test.ts`                              | The fixture uses a neutral `globex/widgets` slug and aligns the account owner with it. The rules have no neutral fixture mapping. |
| `packages/source-control-github/src/server/gitHubPullRequestEvents.test.ts`                      | The fixture uses `acme/widgets` and a matching event URL. The rules preserve upstream pull request URLs.                          |
| `packages/source-control-github/src/server/gitHubRepositoryResolution.test.ts`                   | The fixture has a standalone owner field. The repository rule matches the joined slug.                                            |

</details>

## Legacy-spelling hunks

On `main` at `fcbcec3d6b`, `node scripts/rebrand/l3-codemod.ts --check` reports 17 files, 26 lines, and 0 path moves. Fifteen files retain T3 names in legacy readers, cleanup comments, or compatibility fixtures. Two updater tests use the upstream repo name to test rejection.

<details>
<summary>All 17 files reported by the codemod check</summary>

| Path                                                                    | Stack commit # | Retained spelling                                                     |
| ----------------------------------------------------------------------- | -------------: | --------------------------------------------------------------------- |
| `apps/desktop/src/app/DesktopConnectionCatalogStore.ts`                 |              6 | Comment identifying legacy T3 Connect relay entries.                  |
| `apps/desktop/src/updates/DesktopUpdates.test.ts`                       |              8 | Foreign update feed with the repo name `t3code`.                      |
| `apps/mobile/src/features/threads/new-task-flow-provider.test.tsx`      |              6 | Legacy `t3.json` project fallback.                                    |
| `apps/server/src/auth/EnvironmentAuth.ts`                               |              6 | Comments identifying T3 Connect sessions and pairing links to revoke. |
| `apps/server/src/auth/EnvironmentAuthAdmin.test.ts`                     |              6 | Legacy T3 Connect session revocation test.                            |
| `apps/server/src/auth/replayMarkers.ts`                                 |              6 | Comment identifying replay markers left by T3 Connect.                |
| `apps/server/src/mcp/toolkits/project/handlers.test.ts`                 |              6 | Legacy `t3.json` project fallback.                                    |
| `apps/server/src/persistence/AuthPairingLinks.ts`                       |              6 | SQL comment identifying old T3 Connect requests.                      |
| `apps/server/src/storageCleanup.test.ts`                                |              6 | Legacy `refs/t3/` checkpoint cleanup fixture.                         |
| `apps/server/src/vcs/GitVcsDriver.ts`                                   |              6 | Legacy checkpoint matcher for `refs/t3/` and `refs/t3code/`.          |
| `apps/server/src/workspace/TaskFolders.test.ts`                         |              6 | Legacy `t3.json` task folder fixture.                                 |
| `apps/server/src/workspace/WorkspaceFolders.test.ts`                    |              6 | Legacy `t3.json` workspace folder fixture.                            |
| `apps/web/src/components/files/projectFilesQueryState.refresh.test.tsx` |              6 | Legacy `t3.json` project refresh fixture.                             |
| `apps/web/src/lib/l3ProjectFileDefaults.logic.test.ts`                  |              6 | Legacy `t3.json` defaults and fallback fixtures.                      |
| `packages/shared/src/composerContextReferences.test.ts`                 |              6 | Stored `t3_context` envelope fixtures.                                |
| `packages/shared/src/composerContextReferences.ts`                      |              6 | Legacy `t3_context` envelope reader.                                  |
| `scripts/build-desktop-artifact.test.ts`                                |              8 | Rejection tests for `pingdotgg/t3code` release configuration.         |

</details>

## Codemod vs stack

The codemod owns every edit a rule can state without knowing the file's intent; the stack owns the rest.

- **`rules.json`:** renames, deletion of files and directories L3 drops (`deletePaths`), imports of deleted modules, lines that only name a removed T3 service field (`deleteLines`), and fixture files where the upstream repo stands for the fork's own (`fixtureRepoPaths`). Prefer a directory prefix over single files, so upstream's new files in a removed service go too. A content rule must keep the match length; a line or path pass runs after the renames and matches L3 spellings.
- **The stack:** any edit that needs judgement about the code around it: removing a call site, a branch, a test case or a component; legacy readers; new L3 features.
- **Imports of deleted modules:** a small scanner finds complete top-level `import … from`, `import "x"`, `export … from` and `export * from` statements, over several lines if needed. It removes only those whose module `deletePaths` removes, and leaves any syntax it does not recognise, such as import attributes or code after the statement on its last line.
- **`deleteLines`:** a matching line goes only when the scanner shows it is a whole object property or array element ending in `,`, directly after `{`, `[` or `,` inside an object or array literal. Statements, interface members, call arguments and multi-line values stay for the stack, and after an unterminated string or mismatched bracket the file keeps every line. Each rule has `paths` limited to the directories where upstream uses that form.
- Before adding a line rule, check it against main and the newest upstream: running the codemod on the stack base and diffing the result with main must not grow any file's diff, and every line it removes upstream must leave the file parsing. Scope it with `paths` when main keeps a matching line, as with `relayManaged` in the mobile connection migration.
- **Workflows:** the codemod deletes `.github/workflows/` and `.github/actions/` whole, plus every upstream `.github/scripts/` file except `ci-changes.cjs` and its types, which `scripts/check-changed.ts` imports. A sync branch therefore never carries upstream workflow code, even before review; L3's `ci.yml` and `release.yml` come back as additions in stack commit 4 and `sync-upstream.yml` in the tooling commit. Issue templates, `SECURITY.md`, the triage playbook and the PR template stay with upstream. L3's workflows use no local `uses: ./…` actions today. A workflow that adds one must add the action in the same stack commit; check with `git grep -h 'uses: \./' -- .github/workflows | sed 's/.*uses: //'` and confirm each path exists in the assembled tree.

## Stack shrink

`l3/stack-next` rebuilds the stack after the codemod took over the mechanical edits. The codemod commit is regenerated on `276d1ee5fa` with this branch's `scripts/rebrand`; the eight category commits keep the path partition of `build-stack.ts`, and a ninth commit, `chore(sync): upstream sync tooling and audit`, carries `scripts/sync/**` and `.github/workflows/sync-upstream.yml`. The tables and lists above describe the earlier `l3/stack` at `5b4154ff43`.

| Stack                                                     | Paths | Added lines | Removed lines |
| --------------------------------------------------------- | ----: | ----------: | ------------: |
| `l3/stack` (`27c43b6bcb..5b4154ff43`)                     |  1468 |       19905 |        144606 |
| `l3/stack-next`, first shrink (`c6fd74747a..`)            |   868 |       20928 |         31598 |
| `l3/stack-next`, whole-workflow deletion (`a2ff26f8d2..`) |   870 |       21374 |         29313 |

The added lines grow by the new `rules.json` entries and, in the second rebuild, by `ci.yml` and `release.yml`, which are now whole additions instead of edits of upstream's files. The second rebuild also hands back to the stack the lines the stricter `deleteLines` no longer removes: statements naming `__clerk_internal_electron_passkeys` and `L3CODE_TELEMETRY_ENABLED`, `relayManaged` interface members, and one call argument in `window.test.ts`.

### What moved into the codemod

| Rule or pass                                                                                                                                                                                                                                                                                                                                                                                                               | Replaces in the stack                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deletePaths`: 19 directory prefixes (`.github/actions/`, `.github/workflows/`, `.macroscope/`, `infra/`, `packaging/`, `scripts/npm-launcher/`, `apps/mobile/src/features/{cloud,diagnostics,observability,updates,settings/lib}/`, `apps/server/src/{relay,telemetry}/`, `apps/web/src/{cloud,observability}/`, `apps/web/src/components/{clerk,cloud,mcp}/`, `packages/client-runtime/src/relay/`) and 204 single files | All 583 deletions: 555 in commit 2, 22 in commit 3, 5 in commit 4, 1 in commit 8. It also deletes upstream `ci.yml` and `release.yml`, which commit 4 adds back as L3's own |
| `dropImportsOfDeletedPaths`: import and export-from statements whose relative, `@l3tools/{contracts,shared,client-runtime}/` or web `~/` module is deleted                                                                                                                                                                                                                                                                 | Import lines across commits 2, 3, 6 and 8                                                                                                                                   |
| `deleteLines`: `relayManaged`, `removeRelayEnvironments`, `relayClientLogPath` and `L3CODE_TELEMETRY_ENABLED` properties and array elements, each scoped to its directories                                                                                                                                                                                                                                                | Field and setting lines in commit 2                                                                                                                                         |
| `fixtureRepoPaths` plus rule 12 (quoted `pingdotgg` owner) in 8 test files                                                                                                                                                                                                                                                                                                                                                 | Fixture renames in commits 1 and 2                                                                                                                                          |

### Conflict classification

Measured by cherry-picking each stack onto upstream `fa0deb4b71` after its own codemod; every conflict was resolved with the stack's side so later commits still apply. The old stack's conflicts at `fa0deb4b71` are the same 208 UU, 155 UD and 13 DU paths as the `1432414a5d` trial. Of the 208 UU files, 17 no longer conflict: 6 were (a) rename-shaped fixture residue and 11 were (b) mechanical line or import removals. The 155 UD conflicts were (b) deletions and are gone, as are two DU conflicts whose stack edit was an import of a deleted module. The remaining 191 UU and 11 DU files are (c) hand edits: removed call sites, components and test cases, the updater and data-home features, branding assets upstream deleted, and fixtures that mix kept and renamed upstream refs (`runtimeLayer.test.ts`, `CommandPalette.logic.test.ts`, `GitHubAppSignIn.test.ts`). Replaying the saved conflicts with every pure-deletion line the stack makes removed by a pass, the most any line rule could reach is 179 UU.

| Stack commit     | Old UU / UD / DU | Old hunks / lines | New UU / UD / DU | New hunks / lines | Fixed (a) / (b) |
| ---------------- | ---------------: | ----------------: | ---------------: | ----------------: | --------------: |
| 1 residue        |        9 / 0 / 0 |          12 / 753 |        3 / 0 / 0 |           4 / 487 |           6 / 0 |
| 2 T3 removals    |    101 / 146 / 6 |        194 / 9427 |       91 / 0 / 4 |        173 / 9227 |          0 / 10 |
| 3 branding       |       24 / 6 / 3 |          39 / 455 |       24 / 0 / 3 |          39 / 455 |           0 / 0 |
| 4 repo infra     |        5 / 2 / 0 |           7 / 792 |        5 / 0 / 0 |           7 / 792 |           0 / 0 |
| 5 Improve prompt |       10 / 0 / 1 |          13 / 857 |       10 / 0 / 1 |          13 / 857 |           0 / 0 |
| 6 data home      |       24 / 0 / 3 |         54 / 3243 |       24 / 0 / 3 |         54 / 3234 |           0 / 0 |
| 7 push           |        5 / 0 / 0 |          11 / 792 |        5 / 0 / 0 |          11 / 785 |           0 / 0 |
| 8 updater        |       30 / 1 / 0 |         78 / 4043 |       29 / 0 / 0 |         73 / 4007 |           0 / 1 |
| 9 sync tooling   |            clean |                   |            clean |                   |                 |
| Total            |   208 / 155 / 13 |       408 / 20362 |     191 / 0 / 11 |       374 / 19844 |          6 / 11 |

`-X diff-algorithm=histogram` gives the same counts as the default on `l3/stack-next`.

### Re-measure at `5e2cbe22b1`

One replay of each stack onto upstream `5e2cbe22b1` after its own codemod, resolving every conflict with the stack's side. The first row is the shrunk stack at `ee4381c470` (the sync manifest); the second is the rebuild with whole-workflow deletion and the stricter `deleteLines`. Hunks count conflict markers.

| Stack commit     | First shrink files / hunks | Rebuild files / hunks | Change                                                                                                                                                                                            |
| ---------------- | -------------------------: | --------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 residue        |                      3 / 4 |                 3 / 4 |                                                                                                                                                                                                   |
| 2 T3 removals    |                   95 / 173 |              99 / 177 | `verify-preload-bundle.test.mjs`, `DesktopBackendConfiguration.test.ts` and both `state/environments.ts` now conflict on lines `deleteLines` left to the stack (statements and interface members) |
| 3 branding       |                    27 / 38 |               27 / 38 |                                                                                                                                                                                                   |
| 4 repo infra     |                      5 / 7 |                 4 / 5 | `.github/workflows/ci.yml` no longer conflicts: upstream's copy is gone and L3's is an addition                                                                                                   |
| 5 Improve prompt |                    11 / 13 |               11 / 13 |                                                                                                                                                                                                   |
| 6 data home      |                    27 / 54 |               27 / 54 |                                                                                                                                                                                                   |
| 7 push           |                     5 / 11 |                5 / 11 |                                                                                                                                                                                                   |
| 8 updater        |                    29 / 73 |               29 / 73 |                                                                                                                                                                                                   |
| 9 sync tooling   |                      clean |                 clean |                                                                                                                                                                                                   |
| Total            |                  202 / 373 |             205 / 375 |                                                                                                                                                                                                   |

At `5e2cbe22b1` the line rules remove 18 lines, all single-line properties or array elements; each affected file still parses.

The scanner later became stricter: a line goes only when its single top-level comma is code (not in a comment), and import removal skips statements followed by a `with`/`assert` clause on a later line and anything after JSX. Re-running the codemod on `5e2cbe22b1` gives identical output for all 9,620 rewritten files.

Upstream's local read-aloud feature downloads `audio.cpp` runtime builds from `pingdotgg/audio.cpp` GitHub releases. The owner kept it: these are GitHub release assets, not a T3-hosted service. `allowlist.txt` covers only `pingdotgg/audio\.cpp` (14 lines at `5e2cbe22b1`), until the fork publishes its own builds.

## Derived files

| Files                                                    | Regeneration                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm-lock.yaml`                                         | Run `pnpm install --no-frozen-lockfile` against the assembled workspace manifests.                                                                                                                                                                                                                                                                                                                                              |
| `apps/{web,mobile,desktop}/src/i18n/translations/*.json` | `scripts/sync/i18n-derive.ts` runs `vp run i18n:generate` in each app to generate the GT catalogs from the assembled sources. Rekey translations from the codemod commit by matching renamed English text to the new hash keys. Merge each key three ways against the previous codemod commit as the base, so a translation changed only on `main` survives; when both sides changed, `main` wins and the report lists the key. |

The stack leaves these files at the codemod commit's versions. The proof excludes the lockfile and all 33 catalogs because dependency resolution and generated hash keys follow the assembled upstream tree. Their regeneration follows stack application.

## Intentionally dropped

None. `scripts/sync/gate-exclude.txt` mirrors the empty list. The gate excludes the derived files separately.

## Upstream drift notes

`upstream/main` at `0e82795b8dca96ca277e55c88303253da5225fa8` is 492 commits past the fork point, as counted by `git rev-list --count 276d1ee5fa..upstream/main`. `git diff --name-only 276d1ee5fa upstream/main` reports 4,853 changed paths. Applying `loadCodemod(repoRoot).rewritePath` to each upstream path and intersecting with `partition.tsv` gives 590 overlaps. The list uses L3 path names and includes stack additions, modifications, and deletions that overlap the upstream diff.

| Stack commit # | Overlapping paths |
| -------------: | ----------------: |
|              1 |                18 |
|              2 |               386 |
|              3 |                41 |
|              4 |                 9 |
|              5 |                23 |
|              6 |                51 |
|              7 |                12 |
|              8 |                50 |
|          Total |               590 |

<details>
<summary>All 590 overlapping paths, by stack commit</summary>

**Stack commit 1 (18)**

- `apps/mobile/src/features/prompt-links/prompt-link-model.test.ts`
- `apps/mobile/src/lib/enrichedLinkPresentation.ts`
- `apps/server/src/mcp/toolkits/pullRequests/handlers.test.ts`
- `apps/server/src/orchestration-v2/ProjectionStore.test.ts`
- `apps/server/src/orchestration-v2/ProjectionStore.ts`
- `apps/server/src/orchestration-v2/WireProjection.ts`
- `apps/server/src/orchestration-v2/runtimeLayer.test.ts`
- `apps/web/src/components/CommandPalette.logic.test.ts`
- `apps/web/src/components/ReopenClosedViewShortcut.browser.test.tsx`
- `apps/web/src/themePalette.ts`
- `packages/client-runtime/src/changeRequestLinks.test.ts`
- `packages/client-runtime/src/promptLinks.test.ts`
- `packages/client-runtime/src/state/filesystem.test.ts`
- `packages/client-runtime/src/threadPullRequests.test.ts`
- `packages/shared/src/l3McpToolPresentation.ts`
- `packages/shared/src/toolOutput.ts`
- `packages/source-control-github/src/server/GitHubAppSignIn.test.ts`
- `packages/source-control-github/src/server/gitHubRepositoryResolution.test.ts`

**Stack commit 2 (386)**

- `.github/actions/setup-apt-mirrors/action.yml`
- `.github/scripts/check-nightly-release.cjs`
- `.github/scripts/check-nightly-release.test.cjs`
- `.github/scripts/mobile-ios-preview-record.test.cjs`
- `.github/scripts/mobile-preview-comment.test.cjs`
- `.github/scripts/relay-state-output.test.cjs`
- `.github/scripts/test-delta.cjs`
- `.github/scripts/test-delta.test.cjs`
- `.github/scripts/thread-transfer-report.cjs`
- `.github/scripts/thread-transfer-report.test.cjs`
- `.github/scripts/vercel-deployment-output.test.cjs`
- `.github/scripts/workflow-credentials.test.cjs`
- `.github/workflows/mobile-dev-client.yml`
- `.github/workflows/release-desktop.yml`
- `.github/workflows/thread-transfer-report.yml`
- `.macroscope/check-run-agents/effect-service-conventions.md`
- `.macroscope/check-run-agents/test-signal.md`
- `apps/desktop/scripts/verify-preload-bundle.test.mjs`
- `apps/desktop/src/app/CodexAuthCallback.test.ts`
- `apps/desktop/src/app/DesktopClerk.test.ts`
- `apps/desktop/src/backend/DesktopBackendConfiguration.test.ts`
- `apps/desktop/src/electron/ElectronProtocol.test.ts`
- `apps/desktop/src/electron/ElectronProtocol.ts`
- `apps/desktop/src/ipc/methods/window.test.ts`
- `apps/desktop/src/preload.ts`
- `apps/desktop/src/preview/Manager.test.ts`
- `apps/desktop/src/preview/Manager.ts`
- `apps/desktop/src/preview/PasskeyBridge.test.ts`
- `apps/desktop/src/shell/DesktopShellEnvironment.test.ts`
- `apps/desktop/src/window/DesktopWindow.test.ts`
- `apps/desktop/src/window/DesktopWindow.ts`
- `apps/desktop/src/window/RemoteRequestHeaders.test.ts`
- `apps/desktop/vite.config.ts`
- `apps/mobile/README.md`
- `apps/mobile/app.config.test.ts`
- `apps/mobile/scripts/generate-uniwind-themes.test.ts`
- `apps/mobile/scripts/sourcemap-upload.test.ts`
- `apps/mobile/src/Stack.tsx`
- `apps/mobile/src/connection/migration.test.ts`
- `apps/mobile/src/connection/platform.ts`
- `apps/mobile/src/connection/storage.ts`
- `apps/mobile/src/features/agent-awareness/liveActivityPreferences.test.ts`
- `apps/mobile/src/features/agent-awareness/remoteRegistration.test.ts`
- `apps/mobile/src/features/cloud/CloudAuthProvider.test.ts`
- `apps/mobile/src/features/cloud/L3ConnectProfilePage.tsx`
- `apps/mobile/src/features/cloud/connectOnboarding.test.ts`
- `apps/mobile/src/features/cloud/dpop.test.ts`
- `apps/mobile/src/features/cloud/dpop.ts`
- `apps/mobile/src/features/cloud/linkEnvironment.test.ts`
- `apps/mobile/src/features/cloud/managedRelayState.ts`
- `apps/mobile/src/features/cloud/managedRelayTokenStore.test.ts`
- `apps/mobile/src/features/cloud/publicConfig.test.ts`
- `apps/mobile/src/features/connection/CloudEnvironmentRows.tsx`
- `apps/mobile/src/features/connection/ConnectDeviceApprovalCoordinator.tsx`
- `apps/mobile/src/features/connection/ConnectionEnvironmentRow.tsx`
- `apps/mobile/src/features/connection/ConnectionsNewRouteScreen.test.tsx`
- `apps/mobile/src/features/connection/connectDeviceApproval.test.ts`
- `apps/mobile/src/features/connection/environmentSections.test.ts`
- `apps/mobile/src/features/connection/pairing.test.ts`
- `apps/mobile/src/features/diagnostics/crash-log-model.test.ts`
- `apps/mobile/src/features/home/home-empty-state.test.ts`
- `apps/mobile/src/features/home/home-list-filter-menu.test.ts`
- `apps/mobile/src/features/home/workspace-connection-status.test.ts`
- `apps/mobile/src/features/layout/workspace/workspace-tab-navigation.test.ts`
- `apps/mobile/src/features/pull-requests/usePullRequestEnvironmentFallback.test.tsx`
- `apps/mobile/src/features/settings/SettingsEnvironmentsRouteScreen.tsx`
- `apps/mobile/src/features/settings/SettingsRouteScreen.tsx`
- `apps/mobile/src/features/settings/environment-maintenance.test.ts`
- `apps/mobile/src/features/settings/environmentUpdateCheck.test.ts`
- `apps/mobile/src/features/settings/settings-search.ts`
- `apps/mobile/src/features/showcase/showcaseEnvironmentRows.ts`
- `apps/mobile/src/features/threads/ThreadFeed.tsx`
- `apps/mobile/src/features/threads/ThreadRouteScreen.tsx`
- `apps/mobile/src/features/threads/thread-list-v2-items.tsx`
- `apps/mobile/src/features/threads/useCanShareWithGuest.ts`
- `apps/mobile/src/features/updates/app-updates.test.ts`
- `apps/mobile/src/lib/appLinking.test.ts`
- `apps/mobile/src/lib/appLinking.ts`
- `apps/mobile/src/lib/composerContextClipboard.test.ts`
- `apps/mobile/src/native/workspace-stack-projection.test.ts`
- `apps/mobile/src/persistence/mobile-preferences.ts`
- `apps/mobile/src/persistence/mobile-storage.test.ts`
- `apps/mobile/src/state/environments.ts`
- `apps/mobile/src/state/remote-environment-projections.ts`
- `apps/mobile/src/state/remote-runtime-types.ts`
- `apps/mobile/src/state/server.ts`
- `apps/mobile/src/state/threadOutboxDelivery.permissions.test.ts`
- `apps/mobile/src/state/threadOutboxDelivery.test.ts`
- `apps/mobile/src/state/threadOutboxDelivery.ts`
- `apps/mobile/src/state/use-composer-drafts.test.ts`
- `apps/mobile/src/state/use-composer-drafts.ts`
- `apps/mobile/src/state/use-remote-environment-registry.ts`
- `apps/mobile/src/state/workspaceModel.test.ts`
- `apps/mobile/src/widgets/agentActivityWidgetTimeline.test.ts`
- `apps/server/scripts/acp-mock-agent.ts`
- `apps/server/src/auth/EnvironmentAuth.test.ts`
- `apps/server/src/auth/McpOAuth.test.ts`
- `apps/server/src/cli/connect.test.ts`
- `apps/server/src/cli/connect.ts`
- `apps/server/src/cli/feedback.test.ts`
- `apps/server/src/cli/install.ts`
- `apps/server/src/cli/pair.test.ts`
- `apps/server/src/cli/pair.ts`
- `apps/server/src/cli/sshHelper.ts`
- `apps/server/src/cli/up.connect.test.ts`
- `apps/server/src/cli/up.test.ts`
- `apps/server/src/cloud/CliState.test.ts`
- `apps/server/src/cloud/CliTokenManager.test.ts`
- `apps/server/src/cloud/CloudLink.lifecycle.test.ts`
- `apps/server/src/cloud/CloudLink.test.ts`
- `apps/server/src/cloud/CloudLink.ts`
- `apps/server/src/cloud/ConnectReachability.test.ts`
- `apps/server/src/cloud/ConnectReachability.ts`
- `apps/server/src/cloud/ManagedEndpointRuntime.test.ts`
- `apps/server/src/cloud/ManagedEndpointRuntime.ts`
- `apps/server/src/cloud/config.ts`
- `apps/server/src/cloud/environmentKeys.test.ts`
- `apps/server/src/cloud/http.test.ts`
- `apps/server/src/cloud/linkChecks.test.ts`
- `apps/server/src/cloud/managedTunnelStartup.test.ts`
- `apps/server/src/cloud/npmRelease.test.ts`
- `apps/server/src/cloud/publicConfig.test.ts`
- `apps/server/src/cloud/publicConfig.ts`
- `apps/server/src/cloud/relayResponse.test.ts`
- `apps/server/src/cloud/relayTracing.test.ts`
- `apps/server/src/cloud/traceRelayRequest.test.ts`
- `apps/server/src/desktopUpdate/DesktopUpdateMarker.test.ts`
- `apps/server/src/feedback/FeedbackService.test.ts`
- `apps/server/src/http.test.ts`
- `apps/server/src/http.ts`
- `apps/server/src/mcp/McpDeviceToolkit.test.ts`
- `apps/server/src/mcp/McpHttpServer.test.ts`
- `apps/server/src/mcp/McpHttpServer.ts`
- `apps/server/src/mcp/OrchestratorMcpService.test.ts`
- `apps/server/src/mcp/toolkits/core.test.ts`
- `apps/server/src/observability/Metrics.ts`
- `apps/server/src/orchestration-v2/Adapters/AcpAdapterV2.test.ts`
- `apps/server/src/orchestration-v2/ProviderEventIngestor.ts`
- `apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts`
- `apps/server/src/orchestration-v2/ProviderTurnStartService.ts`
- `apps/server/src/orchestration-v2/RunExecutionService.test.ts`
- `apps/server/src/orchestration-v2/RunExecutionService.ts`
- `apps/server/src/orchestration-v2/http.ts`
- `apps/server/src/peer/PeerClientPairing.test.ts`
- `apps/server/src/peer/PeerLinks.testkit.ts`
- `apps/server/src/peer/PeerThreadRelay.test.ts`
- `apps/server/src/policy/ManagedPolicy.test.ts`
- `apps/server/src/policy/managedLimits.test.ts`
- `apps/server/src/project/ManagedProjectFolders.ts`
- `apps/server/src/provider/AgentContextBudget.test.ts`
- `apps/server/src/provider/CodexChatGptAuth.test.ts`
- `apps/server/src/provider/CodexChatGptAuth.ts`
- `apps/server/src/relay/AgentAwarenessRelay.test.ts`
- `apps/server/src/relay/AgentAwarenessRelay.ts`
- `apps/server/src/scheduledTasks/webhookRoute.test.ts`
- `apps/server/src/serverRuntimeStartup.test.ts`
- `apps/server/src/serverRuntimeStartup.ts`
- `apps/server/src/telemetry/AnalyticsService.test.ts`
- `apps/server/src/telemetry/AnalyticsService.ts`
- `apps/server/src/telemetry/FeatureUsage.test.ts`
- `apps/server/src/telemetry/Identify.test.ts`
- `apps/server/src/telemetry/ProviderDimensions.test.ts`
- `apps/server/src/telemetry/ProviderUsageAnalytics.test.ts`
- `apps/server/src/telemetry/ProviderUsageAnalytics.ts`
- `apps/server/src/testUtils/shardWeights.json`
- `apps/server/src/triage/triagePrompt.test.ts`
- `apps/server/vite.config.ts`
- `apps/web/src/cloud/connectCliAuth.test.ts`
- `apps/web/src/cloud/l3ConnectState.test.ts`
- `apps/web/src/cloud/linkEnvironment.test.ts`
- `apps/web/src/cloud/managedRelayState.ts`
- `apps/web/src/cloud/publicConfig.test.ts`
- `apps/web/src/cloud/relayClientInstallDialog.test.ts`
- `apps/web/src/cloud/relayClientInstallDialog.ts`
- `apps/web/src/cloud/useCloudLinkController.browser.test.tsx`
- `apps/web/src/components/AppRouteModal.browser.test.tsx`
- `apps/web/src/components/ChatView.browser.test.tsx`
- `apps/web/src/components/CommandPalette.tsx`
- `apps/web/src/components/ComposerPromptEditorTiptap.input.browser.test.tsx`
- `apps/web/src/components/ConnectDeviceApprovalCoordinator.tsx`
- `apps/web/src/components/GitHubStarPrompt.test.ts`
- `apps/web/src/components/HostedEmptyState.tsx`
- `apps/web/src/components/ServerUpdateAction.browser.test.tsx`
- `apps/web/src/components/Sidebar.tsx`
- `apps/web/src/components/chat/MarkdownThreadLink.browser.test.tsx`
- `apps/web/src/components/chat/folderDrop.test.ts`
- `apps/web/src/components/chat/useComposerSend.ts`
- `apps/web/src/components/chat/useDraftEnvironmentRouting.browser.test.tsx`
- `apps/web/src/components/clerk/L3ConnectUserProfilePage.tsx`
- `apps/web/src/components/clerk/MobileClientsUserProfilePage.logic.test.ts`
- `apps/web/src/components/clerk/clerkAppearance.test.ts`
- `apps/web/src/components/clerk/electronPasskeys.test.ts`
- `apps/web/src/components/cloud/CloudEnvironmentConnectList.browser.test.tsx`
- `apps/web/src/components/cloud/CloudEnvironmentConnectList.tsx`
- `apps/web/src/components/composerInlineTokenPaste.test.ts`
- `apps/web/src/components/mcp/mcpApps.test.ts`
- `apps/web/src/components/mcp/mcpGate.test.ts`
- `apps/web/src/components/onboarding/WelcomePage.import.browser.test.tsx`
- `apps/web/src/components/onboarding/WelcomePage.tsx`
- `apps/web/src/components/promptLinks/HostedPromptLinkLanding.tsx`
- `apps/web/src/components/promptLinks/copyPromptLink.ts`
- `apps/web/src/components/settings/AddEnvironmentDialog.browser.test.tsx`
- `apps/web/src/components/settings/AddEnvironmentDialog.tsx`
- `apps/web/src/components/settings/ConnectionsSettings.logic.test.ts`
- `apps/web/src/components/settings/EnvironmentRoutesList.browser.test.tsx`
- `apps/web/src/components/settings/EnvironmentRow.tsx`
- `apps/web/src/components/settings/EnvironmentsMap.browser.test.tsx`
- `apps/web/src/components/settings/EnvironmentsMap.tsx`
- `apps/web/src/components/settings/EnvironmentsMapDetails.tsx`
- `apps/web/src/components/settings/IntegrationsSettings.browser.test.tsx`
- `apps/web/src/components/settings/LabsSettingsPanel.scope.browser.test.tsx`
- `apps/web/src/components/settings/LabsSettingsPanel.tsx`
- `apps/web/src/components/settings/LinkedEnvironmentsSettings.tsx`
- `apps/web/src/components/settings/ProviderSettingsPanel.tsx`
- `apps/web/src/components/settings/SavedEnvironmentRows.browser.test.tsx`
- `apps/web/src/components/settings/SettingsSidebarNav.tsx`
- `apps/web/src/components/settings/VoiceSettingsPanel.browser.test.tsx`
- `apps/web/src/components/settings/environmentsMap.logic.test.ts`
- `apps/web/src/components/settings/environmentsMap.logic.ts`
- `apps/web/src/components/settings/settingsLayout.tsx`
- `apps/web/src/components/settings/updateTrackSwitch.logic.test.ts`
- `apps/web/src/components/sidebar/DesktopUpdateStatusIcon.tsx`
- `apps/web/src/components/sidebar/updateEverything.logic.test.ts`
- `apps/web/src/components/sidebar/updateEverythingRun.test.ts`
- `apps/web/src/connection/platform.ts`
- `apps/web/src/connection/storage.test.ts`
- `apps/web/src/connection/storage.ts`
- `apps/web/src/index.css`
- `apps/web/src/lib/bootError.ts`
- `apps/web/src/lib/chunkReloadGuard.test.ts`
- `apps/web/src/lib/runtime.test.ts`
- `apps/web/src/main.tsx`
- `apps/web/src/markdown-clipboard.browser.test.ts`
- `apps/web/src/markdown-clipboard.test.ts`
- `apps/web/src/onboarding/welcomePage.logic.test.ts`
- `apps/web/src/onboarding/welcomePage.logic.ts`
- `apps/web/src/routeTree.gen.ts`
- `apps/web/src/state/desktopUpdate.ts`
- `apps/web/src/state/environments.ts`
- `apps/web/src/state/npmRelease.test.ts`
- `apps/web/src/state/primaryEnvironment.test.ts`
- `apps/web/src/state/server.test.ts`
- `apps/web/src/state/server.ts`
- `apps/web/src/terminal/ghostty/core.test.ts`
- `apps/web/src/terminal/ghostty/surface.test.ts`
- `apps/web/src/versionSkew.test.ts`
- `docs/internals/06_l3-connect.md`
- `docs/user/managed-policy.md`
- `infra/relay/src/accounts/AccountDeletion.test.ts`
- `infra/relay/src/accounts/AccountDeletion.ts`
- `infra/relay/src/agentActivity/AgentActivityPublisher.test.ts`
- `infra/relay/src/agentActivity/ApnsClient.test.ts`
- `infra/relay/src/agentActivity/ApnsDeliveries.test.ts`
- `infra/relay/src/agentActivity/ApnsDeliveryQueue.test.ts`
- `infra/relay/src/agentActivity/DeliveryAttempts.test.ts`
- `infra/relay/src/agentActivity/Devices.test.ts`
- `infra/relay/src/agentActivity/FcmClient.test.ts`
- `infra/relay/src/agentActivity/FcmDeliveries.test.ts`
- `infra/relay/src/agentActivity/LiveActivities.test.ts`
- `infra/relay/src/agentActivity/MobileRegistrations.test.ts`
- `infra/relay/src/agentActivity/agentActivityPolicy.test.ts`
- `infra/relay/src/clientConfig.test.ts`
- `infra/relay/src/deploymentConfig.test.ts`
- `infra/relay/src/environments/CloudflareApiPause.test.ts`
- `infra/relay/src/environments/EnvironmentConnector.test.ts`
- `infra/relay/src/environments/EnvironmentCredentials.test.ts`
- `infra/relay/src/environments/EnvironmentLinker.test.ts`
- `infra/relay/src/environments/EnvironmentLinks.test.ts`
- `infra/relay/src/environments/ManagedEndpointAllocations.test.ts`
- `infra/relay/src/environments/ManagedEndpointProvider.test.ts`
- `infra/relay/src/environments/ManagedEndpointReaper.test.ts`
- `infra/relay/src/environments/ManagedTunnelLimits.test.ts`
- `infra/relay/src/environments/endpointFailure.test.ts`
- `infra/relay/src/hooks/HookForwarder.test.ts`
- `infra/relay/src/hooks/HookForwarder.ts`
- `infra/relay/src/hooks/HookInboxStore.test.ts`
- `infra/relay/src/http/Api.test.ts`
- `infra/relay/src/http/Api.ts`
- `infra/relay/src/l3chat/T3ChatAccounts.test.ts`
- `infra/relay/src/mobileTelemetry/MobileTelemetry.test.ts`
- `infra/relay/src/mobileTelemetry/sourceMap.test.ts`
- `infra/relay/src/persistence/schema.ts`
- `infra/relay/src/previewStages.test.ts`
- `infra/relay/src/previewTunnelSweep.test.ts`
- `infra/relay/src/worker.ts`
- `infra/task-cache/README.md`
- `infra/task-cache/scripts/manage.ts`
- `infra/task-cache/src/Admission.test.ts`
- `infra/task-cache/src/Cache.test.ts`
- `infra/task-cache/src/Cleanup.test.ts`
- `infra/task-cache/src/Savings.test.ts`
- `infra/task-cache/src/WriterRegistry.test.ts`
- `infra/task-cache/src/nativeHook.test.ts`
- `infra/task-cache/src/observability.ts`
- `infra/task-cache/src/runHook.test.ts`
- `infra/task-cache/src/telemetry.test.ts`
- `package.json`
- `packages/client-runtime/src/authorization/layer.test.ts`
- `packages/client-runtime/src/authorization/remote.test.ts`
- `packages/client-runtime/src/connectDeviceNotices.test.ts`
- `packages/client-runtime/src/connectDeviceNotices.ts`
- `packages/client-runtime/src/connection/catalog.ts`
- `packages/client-runtime/src/connection/compatibility.test.ts`
- `packages/client-runtime/src/connection/diagnosis.test.ts`
- `packages/client-runtime/src/connection/driver.test.ts`
- `packages/client-runtime/src/connection/errors.test.ts`
- `packages/client-runtime/src/connection/errors.ts`
- `packages/client-runtime/src/connection/layer.ts`
- `packages/client-runtime/src/connection/model.ts`
- `packages/client-runtime/src/connection/onboarding.test.ts`
- `packages/client-runtime/src/connection/onboarding.ts`
- `packages/client-runtime/src/connection/outdatedHostUpdate.test.ts`
- `packages/client-runtime/src/connection/presentation.test.ts`
- `packages/client-runtime/src/connection/registry.test.ts`
- `packages/client-runtime/src/connection/registry.ts`
- `packages/client-runtime/src/connection/routes.test.ts`
- `packages/client-runtime/src/connection/routes.ts`
- `packages/client-runtime/src/connection/supervisor.ts`
- `packages/client-runtime/src/connection/wakeups.ts`
- `packages/client-runtime/src/errors/transport.test.ts`
- `packages/client-runtime/src/linkBatch.test.ts`
- `packages/client-runtime/src/linkRequest.test.ts`
- `packages/client-runtime/src/platform/storageDocument.test.ts`
- `packages/client-runtime/src/platform/storageDocument.ts`
- `packages/client-runtime/src/relay/cloudAccountService.test.ts`
- `packages/client-runtime/src/relay/cloudAccountService.ts`
- `packages/client-runtime/src/relay/discovery.test.ts`
- `packages/client-runtime/src/relay/discovery.ts`
- `packages/client-runtime/src/relay/dpopProof.test.ts`
- `packages/client-runtime/src/relay/errorPresentation.test.ts`
- `packages/client-runtime/src/relay/errorPresentation.ts`
- `packages/client-runtime/src/relay/managedRelay.test.ts`
- `packages/client-runtime/src/relay/managedRelay.ts`
- `packages/client-runtime/src/relay/managedRelayState.test.ts`
- `packages/client-runtime/src/relay/managedRelayState.ts`
- `packages/client-runtime/src/rpc/client.test.ts`
- `packages/client-runtime/src/rpc/client.ts`
- `packages/client-runtime/src/rpc/http.ts`
- `packages/client-runtime/src/rpc/session.ts`
- `packages/client-runtime/src/state/boundedThreadSnapshotHttp.ts`
- `packages/client-runtime/src/state/connections.ts`
- `packages/client-runtime/src/state/environmentHttpAuth.test.ts`
- `packages/client-runtime/src/state/orchestration.ts`
- `packages/client-runtime/src/state/presentation.ts`
- `packages/client-runtime/src/state/shell-sync.test.ts`
- `packages/client-runtime/src/state/shell.ts`
- `packages/client-runtime/src/state/shellSnapshotHttp.ts`
- `packages/client-runtime/src/state/threadHistoryHttp.ts`
- `packages/client-runtime/src/state/threads-atoms.test.ts`
- `packages/client-runtime/src/state/threads.ts`
- `packages/client-runtime/src/threadReference.test.ts`
- `packages/client-runtime/src/voice-input/environment.ts`
- `packages/contracts/src/environmentHttp.ts`
- `packages/contracts/src/index.ts`
- `packages/contracts/src/orchestrationV2.ts`
- `packages/contracts/src/relay.test.ts`
- `packages/contracts/src/relay.ts`
- `packages/contracts/src/resourceTelemetry.ts`
- `packages/contracts/src/settings.test.ts`
- `packages/shared/src/codexAuthHandoff.test.ts`
- `packages/shared/src/dpop.test.ts`
- `packages/shared/src/l3ProjectFile.test.ts`
- `packages/shared/src/otelEnvironment.test.ts`
- `packages/shared/src/otelEnvironment.ts`
- `packages/shared/src/promptLinks.test.ts`
- `packages/shared/src/promptLinks.ts`
- `packages/shared/src/relayAuth.test.ts`
- `packages/shared/src/relayClient.test.ts`
- `packages/shared/src/relayJwt.ts`
- `packages/shared/src/remote.test.ts`
- `packages/shared/src/threadLinks.test.ts`
- `packages/shared/src/threadLinks.ts`
- `packages/shared/src/threadLinksCopy.ts`
- `packages/ssh/src/tunnel.ts`
- `packages/tailscale/src/tailscale.test.ts`
- `packages/tailscale/src/tailscale.ts`
- `pnpm-workspace.yaml`
- `scripts/build-npm-launcher.test.ts`
- `scripts/lib/cli-external-packages.test.ts`
- `scripts/lib/cli-external-packages.ts`
- `scripts/lib/resolve-catalog.test.ts`
- `scripts/merge-release-update-manifests.test.ts`
- `scripts/merge-update-manifests.test.ts`
- `scripts/notify-discord-release.test.ts`
- `scripts/release-smoke.ts`
- `vite.config.ts`

**Stack commit 3 (41)**

- `AGENTS.md`
- `README.md`
- `SECURITY.md`
- `apps/marketing/src/assets/social-card.webp`
- `apps/marketing/src/i18n/de.ts`
- `apps/marketing/src/i18n/en.ts`
- `apps/marketing/src/i18n/es.ts`
- `apps/marketing/src/i18n/fr.ts`
- `apps/marketing/src/i18n/ja.ts`
- `apps/marketing/src/i18n/ko.ts`
- `apps/marketing/src/i18n/pl.ts`
- `apps/marketing/src/i18n/pt-BR.ts`
- `apps/marketing/src/i18n/ru.ts`
- `apps/marketing/src/i18n/zh.ts`
- `apps/marketing/src/lib/platform.test.ts`
- `apps/marketing/src/lib/platform.ts`
- `apps/marketing/src/lib/releases.test.ts`
- `apps/marketing/src/lib/releases.ts`
- `apps/marketing/src/pages/[...locale]/download.astro`
- `apps/marketing/src/pages/[...locale]/index.astro`
- `apps/marketing/src/pages/llms.txt.ts`
- `apps/mobile/app.config.ts`
- `apps/mobile/assets/android-splash-icon-dev.png`
- `apps/mobile/assets/android-splash-icon-nightly.png`
- `apps/mobile/assets/android-splash-icon-prod.png`
- `apps/mobile/package.json`
- `apps/mobile/src/components/BrandMark.tsx`
- `apps/mobile/src/components/CompactBrandTitle.tsx`
- `apps/mobile/src/features/settings/lib/legal-document-url.test.ts`
- `apps/mobile/src/lib/projectIcon.test.ts`
- `docs/internals/09_connection-runtime.md`
- `docs/operations/00_development.md`
- `docs/user/appearance.md`
- `docs/user/install.md`
- `docs/user/prompt-links.md`
- `docs/user/remote-access.md`
- `docs/user/telemetry.md`
- `docs/user/welcome-page.md`
- `scripts/check-changed.test.ts`
- `scripts/check-changed.ts`
- `scripts/export-android-icons.ts`

**Stack commit 4 (9)**

- `.github/workflows/ci.yml`
- `apps/desktop/package.json`
- `apps/server/package.json`
- `apps/web/package.json`
- `packages/contracts/package.json`
- `scripts/aur-release.test.ts`
- `scripts/generate-release-notes.test.ts`
- `scripts/linux-glibc.test.ts`
- `scripts/resolve-previous-release-tag.test.ts`

**Stack commit 5 (23)**

- `apps/mobile/src/features/voice-input/ComposerDictationControl.tsx`
- `apps/mobile/vite.config.ts`
- `apps/server/src/git/GitManager.test.ts`
- `apps/server/src/orchestration-v2/ProviderEventIngestor.test.ts`
- `apps/server/src/provider/codexLaunchArgs.test.ts`
- `apps/server/src/provider/providerMaintenanceRunner.test.ts`
- `apps/server/src/speech/http.test.ts`
- `apps/server/src/textGeneration/CodexTextGeneration.test.ts`
- `apps/server/src/textGeneration/CodexTextGeneration.ts`
- `apps/web/src/components/chat/ChatComposer.tsx`
- `apps/web/src/components/settings/VoiceSettingsPanel.tsx`
- `apps/web/src/components/settings/settingsSearch.test.ts`
- `apps/web/src/components/settings/useAvailableSettingsSearchItems.ts`
- `apps/web/src/composer-code-block.ts`
- `apps/web/src/composer-rich-text-doc.test.ts`
- `apps/web/src/routes/_chat.settings.tsx`
- `docs/user/composer.md`
- `packages/client-runtime/package.json`
- `packages/contracts/src/settings.ts`
- `packages/provider-core/src/server/textGenerationOperations.test.ts`
- `packages/provider-opencode/src/server/driver.ts`
- `packages/shared/src/composerInlineTokens.test.ts`
- `packages/shared/src/serverSettings.ts`

**Stack commit 6 (51)**

- `apps/desktop/src/app/DesktopAppIdentity.test.ts`
- `apps/desktop/src/app/DesktopConnectionCatalogStore.test.ts`
- `apps/desktop/src/app/DesktopConnectionCatalogStore.ts`
- `apps/desktop/src/app/DesktopEarlyElectronStartup.test.ts`
- `apps/desktop/src/app/DesktopPreReadyFileSystem.test.ts`
- `apps/desktop/src/app/DesktopPreReadyPlatform.test.ts`
- `apps/desktop/src/app/DesktopUserData.test.ts`
- `apps/desktop/src/settings/DesktopAppSettings.test.ts`
- `apps/desktop/src/settings/DesktopClientSettings.test.ts`
- `apps/mobile/src/features/threads/new-task-flow-provider.test.tsx`
- `apps/server/src/auth/EnvironmentAuthAdmin.test.ts`
- `apps/server/src/cli/environment.ts`
- `apps/server/src/cli/up.ts`
- `apps/server/src/guest/GuestShareService.test.ts`
- `apps/server/src/guest/GuestShareService.ts`
- `apps/server/src/mcp/McpInvocationContext.ts`
- `apps/server/src/mcp/toolkits/project/handlers.test.ts`
- `apps/server/src/mcp/toolkits/project/handlers.ts`
- `apps/server/src/os-jank.ts`
- `apps/server/src/peer/PeerForwarding.ts`
- `apps/server/src/project/L3ProjectFileLoader.test.ts`
- `apps/server/src/serverRuntimeState.test.ts`
- `apps/server/src/serverSettings.test.ts`
- `apps/server/src/serverSettings.ts`
- `apps/server/src/storageCleanup.test.ts`
- `apps/server/src/storageCleanup.ts`
- `apps/server/src/vcs/GitVcsDriver.test.ts`
- `apps/server/src/vcs/GitVcsDriver.ts`
- `apps/server/src/vcs/GitVcsDriverCore.test.ts`
- `apps/server/src/vcs/GitVcsDriverCore.ts`
- `apps/server/src/workflows/WorkflowAgentLinks.ts`
- `apps/server/src/workspace/TaskFolders.test.ts`
- `apps/server/src/workspace/TaskFolders.ts`
- `apps/server/src/workspace/WorkspaceFolders.test.ts`
- `apps/server/src/workspace/WorkspaceFolders.ts`
- `apps/web/src/clientPersistenceStorage.test.ts`
- `apps/web/src/components/files/projectFilesQueryState.refresh.test.tsx`
- `apps/web/src/components/settings/SettingsScopeContext.tsx`
- `apps/web/src/lib/l3ProjectFileDefaults.logic.test.ts`
- `apps/web/src/remoteOpen.test.ts`
- `apps/web/src/themeBoot.test.ts`
- `evals/test-signal/README.md`
- `packages/client-runtime/src/connection/supervisor.test.ts`
- `packages/client-runtime/src/webhookAddress.test.ts`
- `packages/contracts/src/pullRequest.test.ts`
- `packages/contracts/src/pullRequest.ts`
- `packages/shared/package.json`
- `packages/shared/src/composerContextReferences.test.ts`
- `packages/shared/src/composerContextReferences.ts`
- `packages/shared/src/databaseMigrationLog.test.ts`
- `packages/shared/src/paletteSearch.test.ts`

**Stack commit 7 (12)**

- `apps/mobile/src/connection/runtime.ts`
- `apps/mobile/src/features/connection/useConnectionController.ts`
- `apps/mobile/src/features/settings/scheduledTaskDraft.test.ts`
- `apps/server/src/persistence/Migrations.test.ts`
- `apps/server/src/persistence/Migrations.ts`
- `apps/server/src/provider/agentContextBudget.json`
- `apps/server/src/scheduledTasks/ScheduledTaskService.ts`
- `apps/server/src/scheduledTasks/ScheduledTaskService.webhook.test.ts`
- `apps/web/src/components/settings/ScheduledTasksSettings.tsx`
- `apps/web/src/components/settings/scheduledTasksSettings.logic.test.ts`
- `apps/web/src/components/settings/scheduledTasksSettings.logic.ts`
- `knip.jsonc`

**Stack commit 8 (50)**

- `apps/desktop/src/app/DesktopApp.test.ts`
- `apps/desktop/src/app/DesktopApp.ts`
- `apps/desktop/src/backend/DesktopBackendConfiguration.ts`
- `apps/desktop/src/updates/DesktopRemoteUpdates.test.ts`
- `apps/desktop/src/updates/DesktopUpdates.test.ts`
- `apps/desktop/src/updates/githubUpdateFeed.test.ts`
- `apps/desktop/src/window/DesktopApplicationMenu.test.ts`
- `apps/mobile/src/App.tsx`
- `apps/mobile/src/features/settings/SettingsEnvironmentDetailRouteScreen.tsx`
- `apps/server/src/auth/RpcAuthorization.test.ts`
- `apps/server/src/auth/RpcAuthorization.ts`
- `apps/server/src/cli/config.ts`
- `apps/server/src/cli/invocation.test.ts`
- `apps/server/src/cli/service.test.ts`
- `apps/server/src/cli/update.test.ts`
- `apps/server/src/cloud/bootService.test.ts`
- `apps/server/src/cloud/bootService.ts`
- `apps/server/src/cloud/pinnedRuntime.test.ts`
- `apps/server/src/cloud/pinnedRuntime.ts`
- `apps/server/src/cloud/selfUpdate.test.ts`
- `apps/server/src/desktopUpdate/DesktopAppUpdate.test.ts`
- `apps/server/src/environment/ServerEnvironment.test.ts`
- `apps/server/src/environment/ServerEnvironment.ts`
- `apps/server/src/feedback/FeedbackReport.ts`
- `apps/server/src/observability/RpcInstrumentation.ts`
- `apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts`
- `apps/server/src/server.ts`
- `apps/server/src/serviceLauncher.ts`
- `apps/server/src/ws.test.ts`
- `apps/server/src/ws.ts`
- `apps/web/src/components/ChatView.tsx`
- `apps/web/src/components/desktopUpdate.logic.test.ts`
- `apps/web/src/components/settings/ConnectionsSettings.tsx`
- `apps/web/src/components/settings/SavedEnvironmentRows.tsx`
- `apps/web/src/components/settings/SettingsPanels.tsx`
- `apps/web/src/components/settings/settingsSearch.ts`
- `apps/web/src/components/sidebar/SidebarUpdatePill.browser.test.tsx`
- `apps/web/vite.config.ts`
- `docs/user/background-service.md`
- `docs/user/cli.md`
- `packages/client-runtime/src/state/runtime.ts`
- `packages/client-runtime/src/state/server.test.ts`
- `packages/client-runtime/src/state/server.ts`
- `packages/contracts/src/clientRpcPermissions.ts`
- `packages/contracts/src/environment.ts`
- `packages/contracts/src/rpc.ts`
- `packages/contracts/src/server.ts`
- `scripts/build-desktop-artifact.test.ts`
- `scripts/build-desktop-artifact.ts`
- `scripts/install.test.ts`

</details>
