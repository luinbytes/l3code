# Upstream sync

## Model

`upstream/main` stays pristine. The branch `l3/stack` holds an upstream commit (the stack base), then one codemod commit (`chore(sync): apply the L3 rebrand codemod ...`), then the hand-written L3 patch stack. Nobody edits the stack by hand: each promotion to `main` extracts the merged nightly PRs onto it (see [Extraction](#extraction)). A sync takes a newer upstream commit, runs the codemod from `scripts/rebrand/`, cherry-picks the stack onto it, regenerates derived files, runs the gates and opens a PR into the base branch. The PR's last commit has the selected base commit as its first parent, so it merges without conflicts and records upstream ancestry.

## Run it

```sh
scripts/sync/sync-upstream.sh extract           # extend l3/stack up to origin/main, gate it, print the push
scripts/sync/sync-upstream.sh gate              # does l3/stack itself reproduce nightly?
scripts/sync/sync-upstream.sh fold              # manual fallback: commit nightly's missing changes onto the stack
scripts/sync/sync-upstream.sh sync --skip-checks # skip the checks listed under Gates
```

Run these commands from a clean checkout. Assembly runs in detached worktrees beside the checkout. `sync` writes a report to `<git dir>/sync-report.md` and creates `sync/upstream-<YYYYMMDD>` as its last step. It refuses to replace an existing branch. Use `--help` for ref and path options.

The base branch defaults to `nightly`. For a local trial sync targeting another branch, pass `--base <branch>` to `gate`, `sync`, `finish`, or `publish.sh`. `--main <ref>` pins the L3 base commit. The default is `origin/<base>` or the manifest's pinned commit for `finish`.

The codemod takes about 40 seconds per run. `sync` runs it twice. Codemod runs, installs, i18n derivation, and checks take the lock `/tmp/l3-heavy.lock` with `flock` or macOS `lockf`. Override the path with `SYNC_HEAVY_LOCK`. Running without either tool requires `SYNC_HEAVY_LOCK=none`.

| Exit | Result                                                                                                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | The new branch points to the adopt commit.                                                                                                |
| 1    | A gate or operation failed. Read the error and the report if written.                                                                     |
| 2    | The stack fails to apply to its own base. Repair `l3/stack` before retrying.                                                              |
| 3    | The upstream replay hit a conflict. The branch points to the last clean pick and the manifest defaults to `<git dir>/sync-manifest.json`. |

CI runs `sync` at 05:17 UTC on every third day of the month and on demand in [the sync workflow](../../.github/workflows/sync-upstream.yml). Sync PRs target `nightly`. After they merge and CI passes, they can ship in the next [nightly promotion](../../docs/operations/03_release.md#promote-nightly).

- `assemble` runs upstream code with read-only permissions and no secrets. On exit 0 or 3 it uploads the branch bundle and report. Exit 3 also uploads the manifest.
- `publish` runs `scripts/sync/publish.sh` from trusted `main`. It verifies that the bundle holds exactly the sync branch. For exit 0 it checks the adopt commit's parents and subject before opening a PR. For exit 3 it checks the partial tip and upstream/codemod ancestry. Every workflow and composite action path present on the partial branch must match the trusted base byte for byte. Paths that have yet to be restored may be absent. It updates an open issue only when the publishing account owns it and its body contains the marker for that partial tip. The workflow marks the run failed after the blocked issue is published.

Set the CI secret `SYNC_TOKEN` to a token for `luinbytes` with write access to repository contents, pull requests, and issues. Local publishes use the active GitHub CLI credential or `GH_TOKEN` and check the account before writing. For a blocked run, `VERCEL_TOKEN` enables the optional Board notification. Set `VERCEL_BOARD_URL` to target a specific Board. To use the local Vercel CLI login, pass `--board`. Pass `--no-board` to skip the post. `--dry-run` prints the proposed commands and issue body without making external calls.

The first push requires an empty remote ref. If the push worked but opening the PR or issue failed, rerun the publish job. It accepts the existing ref at the exact same tip and retries the PR or issue. An existing open PR also prevents a duplicate. When publishing after `finish`, a manifest permits an update only from its recorded partial tip and only if that tip is an ancestor of the adopt candidate.

## Resolve a blocked sync

The `sync-blocked` issue names the target base, upstream, the partial branch and the first conflicting stack commit. It lists the status and conflict hunk count for each affected path, plus the full manifest. Larger listings use per-commit counts or overall totals with a reference to the manifest. When only overall totals fit, the resolver command reads the pick list from the saved manifest. Later conflicts are estimates from a detached replay using the stack's side or deleting the path when the stack has no version. A zero hunk count can mean a binary or modify/delete conflict.

1. Start a resolver thread in a separate checkout of the fork. Save the issue's manifest to an absolute path, or download `manifest.json` from the workflow. Use the issue's commands to fetch the partial branch and recreate the extracted stack, whose commits exist only locally. Verify the checked-out tip against `last_clean_sha`.
2. Cherry-pick the issue's remaining SHAs in order with `git cherry-pick --keep-redundant-commits`. Resolve conflicts, stage the result, and continue. If Git refuses an empty resolution, run `git commit --allow-empty --no-edit` and continue any remaining picks. Keep every original commit subject.
3. Switch to the trusted base checkout. With publishing credentials absent from the environment, run `scripts/sync/sync-upstream.sh finish --branch <branch> --manifest <file>`. Finish extracts `origin/l3/stack` up to the manifest's base commit again, starting from the manifest's `extract_since` when the sync bootstrapped a stack without trailers, and requires the manifest's stack SHA. A trusted stack that already is the manifest's stack is accepted as is. If l3/stack moved since assembly, verify the original stack tip (`stack_source_sha`) independently and pass it with `--stack <ref>`. Use `--report <file>` to choose the report path.
4. From the trusted checkout, run `scripts/sync/publish.sh --branch <branch> --manifest <file>` with publishing credentials. If you passed `--main` to `finish`, pass the SHA of that commit as `--main-sha`. If you chose a report path in step 3, pass it again. Close the issue after the PR opens. Lu approves and merges the PR.

`finish` replays the clean prefix on the recorded upstream and codemod commit, skipping empty and already-applied picks as `sync` does. The replay must match the partial branch's tree and clean commits. Each remaining stack commit must have a corresponding resolved commit in order, with its original subject. For every path changed by the original, the resolved commit must change that path, contain the stack's version, or have an explicit decision to keep the upstream version. Hunk-level fidelity is checked by PR review.

L3 drops `agent_feedback` from L3-owned databases at startup ([`shouldDropAgentFeedback`](../../apps/server/src/persistence/Migrations.ts)). Make upstream migrations that alter or index this table no-ops when it is absent.

Use `--decisions <file>` to keep a path upstream for a specific commit. Each line takes `keep-upstream <stack-sha> <path> <reason>`. The SHA can be abbreviated if it is unambiguous. Repeat `--keep-upstream <path>` to keep paths upstream across the remaining stack, including paths with whitespace. Pass `--allow-empty <full-original-sha>` for a deliberately empty resolution of a non-empty commit. This exempts the entire commit from path checks. The report lists these exceptions under **Resolver decisions**.

If the target base moved during resolution, pass `--main <ref>` with its current commit. It must descend from the manifest's pinned base and be on `origin/<base>`. Both the resolved stack tip and the final candidate must match that commit for every path changed since the pinned base, including deletions. The lockfile and generated i18n catalogs are excluded. Fold any missing base changes into the stack or the resolved picks. The report lists both base commits and the paths checked.

The domain check uses `scripts/rebrand/allowlist.txt` from the resolved stack tip. The file must exist. Changes from the pinned codemod source's allowlist are printed and included in the report.

Add `--verify-only` to check the resolved stack, base changes and domains, and print resolver decisions. This skips install, derivation and build checks and leaves the report file and branch alone. It also accepts an existing adopt commit and verifies the resolved stack beneath it. A normal `finish` advances the local branch after writing the report.

Assembled code runs from a detached worktree with `env -i` and an allowlist for the shell, toolchain, CI and lock settings. Locally, omitting `SSH_AUTH_SOCK` removes the environment pointer, but a discoverable agent socket and credential files in `HOME` remain reachable. Run `finish` from a credential-free account for full isolation. CI runs assembly in a separate read-only job without publishing credentials.

## Gates

- **Tree match.** Codemod plus the stack on the stack base must equal `nightly` or the selected base, except derived files and `scripts/sync/gate-exclude.txt`. `sync` and `extract` gate the extracted stack; `gate` and `fold` gate `l3/stack` as it is. A failure lists differing paths. `A` is only on the base, `D` is only in the stack, and `M` is different. It usually means the codemod rules changed: rebuild the codemod commit with `fold`.
- **Stack applies.** Only one conflict is auto-resolved: a stack commit deletes a file upstream modified (status `UD`), and `git diff-tree --no-renames --diff-filter=D` on that stack commit lists that exact path. It stays deleted and the report lists it. Any other upstream conflict, including `UD` on an upstream rename target, produces the blocked branch and manifest with exit 3.
- **Domain check.** After the stack, and again after the lockfile and i18n commit, no T3 domain may remain outside `scripts/rebrand/allowlist.txt`. It scans the committed tree (`git grep <sha>`), and the adopt commit is built on exactly that scanned commit. A grep error fails the sync.
- **`vp run check` (format, lint and typecheck), Knip, i18n check, tests, desktop build.** `sync` and `finish` run these in order and report each result with a log tail on failure. Failures are non-blocking. `--skip-checks` skips all five.

## Extraction

`extract` turns merged work into stack commits by tree arithmetic. The stack tip's tree is the rebuild (upstream base, codemod commit, linear picks), so no codemod run is needed until the gate.

- **Line.** The target is `--main` (default `origin/main`). A target that is not on `origin/<base>` must be a promotion merge with exactly one parent on `origin/<base>` that has the merge's exact tree. Anything else fails. The checkpoints are the first-parent commits of that parent's line: one per merged nightly PR.
- **Start.** Each extracted commit carries the trailer `L3-Extracted-From: <checkpoint>`. Extraction resumes from the checkpoint named by the stack's newest trailer, so a rerun produces no commits and an add-then-revert pair gives the same two commits whether extracted together or apart. The trailer is read with a fixed grammar (the last paragraph, only `Key: value` lines), never through Git's `trailer.*` settings. A stack without trailers fails until it is bootstrapped once with `--since <checkpoint it reproduces>`; `--since` is refused once any trailer exists, so it can never fold several PRs into one commit. The first checkpoint then absorbs any difference, and the gate decides whether the result can ship. A bootstrap that writes nothing (at its own target, or across excluded-only changes) adds an empty `chore(sync): record the extraction start` commit carrying the trailer, as an empty sync residue does, so the next run resumes without `--since`; the gate and later syncs drop it as an empty pick. The start checkpoint must sit on the stack's upstream base, so checkpoints from before a sync never land on the synced stack.
- **Normal checkpoint.** Its tree on gated paths, plus the stack tip's derived and gate-excluded paths, becomes one commit on the stack, unless nothing changed. Each checkpoint uses its own `scripts/sync/gate-exclude.txt`, so a later exclusion never rewrites earlier commits. Additions, edits, deletions and mode changes are all captured. A checkpoint that moves the upstream base without an adopt commit fails. The subject is the PR title with `(#N)`.
- **Sync checkpoint.** A checkpoint whose range holds a two-parent `chore(sync): adopt upstream <hex>` commit merged a sync PR. Sync writes the full upstream SHA; older subjects may hold any prefix of at least four digits. Detection reads the adopt commit, not `--upstream`: the prefix must start the parent of the adopted stack's codemod commit, which is the upstream base, and `--upstream` must contain it. Every other commit in the range whose subject starts `chore(sync): adopt upstream ` fails the extraction, unless it is a single-parent commit inside the adopted stack (an earlier sync's residue carried by this sync). Extraction takes the stack under the adopt commit (without the lockfile and i18n commit). Then it replays the old-stack commits that stack lacks, matched by trailer (by `git patch-id --stable` for legacy commits, never by subject; a key held a different number of times replays every commit with it), skipping empty picks. At the first conflict it stops. The checkpoint's residue commit absorbs the rest exactly. When nothing is left over, the residue is an empty commit: it records the checkpoint, so the next run resumes after it. The gate and later syncs drop it as an empty pick.
- **Determinism.** Author, committer and dates come from the checkpoint (replays keep the original author and message), nothing is signed, commit encoding and merge settings are pinned, so every run on the same inputs gives the same SHAs on any machine.
- **Gate.** `extract` always runs the tree-match gate with the tip's own committed codemod rules, also when nothing was extracted. A change to `scripts/rebrand` rules fails it on purpose. Then run `fold` to rebuild the codemod commit. Only a gated run prints the push, and every push leases the exact old tip: `--force-with-lease=refs/heads/l3/stack:<old tip>`. `--no-gate` does tree arithmetic only and prints no push.

The [promotion workflow](../../.github/workflows/promote-nightly.yml) extracts on every push to `main` in two jobs. `extract-stack` runs `extract` and the gate with read-only permissions and no secrets, and uploads the candidate as a bundle. `publish-stack` holds `PROMOTION_TOKEN` and runs only `scripts/sync/publish.sh --stack` from trusted `main`. Extraction without the gate is tree arithmetic that runs no codemod, so the publisher recomputes it with trusted `main`'s script from the old `l3/stack`, `origin/main`, `origin/nightly` and `upstream/main`. The gated candidate and the bundle tip must both be exactly that SHA, and its tree must equal the promoted commit on gated paths. Then it checks that the credential acts as `luinbytes` and pushes with the lease. A lease failure means `l3/stack` moved; rerun the workflow on `main` with `workflow_dispatch`.

A stack without trailers cannot be recomputed, so its one-time bootstrap is a local push, never CI. Run the gated `extract --since <checkpoint>`, then `scripts/sync/publish.sh --bootstrap --stack <tip> --stack-from <old tip> --main-sha <main>`. It requires the old tip to carry no trailer and the new tip to be complete up to `<main>` (extracting from it gives itself), then asks you to type the tip's SHA.

`sync` and `finish` run the same extraction in memory up to their base commit, so unpromoted nightly PRs never block a sync. The sync manifest records that extracted tip as `stack_sha`, the `l3/stack` it started from as `stack_source_sha`, and any `--since` as `extract_since`; the issue's resolver commands repeat it.

## Contribution rule

Merge hand-written L3 changes into `nightly` as usual. They reach `l3/stack` at the next promotion, one commit per PR. Do not push to `l3/stack` by hand.

Rename changes go in `scripts/rebrand/rules.json` and `allowlist.txt`, never as hand edits of renamed output. After changing the rules, rebuild the codemod commit. The promotion's gate fails until you do. When the base's `scripts/rebrand` differs from the stack's, `fold` assembles with the base's codemod, replays the stack, adds the fold commit, and re-runs the gate on the result with its own committed rules. Whenever the regenerated codemod commit's tree differs from the stack's, the fold sits on the rebuilt stack. Only when that passes does it print the push, with `--force-with-lease` when history was rewritten. `fold` stays the manual fallback for any stack the gate rejects.

To drop a path on purpose, mark it in AUDIT.md and add its pathspec to `scripts/sync/gate-exclude.txt`.

## After a sync PR merges

Nothing. The promotion that ships the sync PR extracts it as a sync checkpoint and moves `l3/stack` onto the synced stack. Trial-base merges never reach `main`, so they never move the stack.

## Derived files

Never in the stack and never tree-gated (`:(top,exclude)pnpm-lock.yaml` and `:(top,exclude,glob)apps/<app>/src/i18n/translations/*.json` for exactly `web`, `mobile` and `desktop`):

- `pnpm-lock.yaml`: `pnpm install --no-frozen-lockfile` (`SYNC_PNPM` overrides the command).
- `apps/{web,mobile,desktop}/src/i18n/translations/*.json`: `scripts/sync/i18n-derive.ts` runs `gt generate` in each app, carries each translation from the codemod commit's T3-English hash to the new L3-English hash, then merges each key three ways: upstream, the L3 base, and the stack's previous codemod commit as the base, each rekeyed from its own `en.json`, so an L3 correction follows its key when the English hash moves. The side that changed from the base wins, even when it changed back to the English seed, so fork-only corrections survive. Without a deciding base, a side holding the seed or lacking the key yields. When both changed and differ, the L3 base wins and the report lists the key as an i18n conflict.

## Follow-ups

- **Read-aloud runtime downloads.** Upstream's local read-aloud feature downloads `audio.cpp` runtime builds from `pingdotgg/audio.cpp` GitHub release assets. The owner decided to keep the feature and allow-list those URLs for now; see `scripts/rebrand/allowlist.txt`. Repoint the downloads to L3's release assets once L3 publishes builds that include the audio runtime:
  - Publish the audio runtime as release assets in `.github/workflows/release.yml`.
  - Repoint the download URLs in `packages/audio-cpp/src/runtime.ts` and `apps/*/LocalSpeechSynthesis*`. Grep for `audio.cpp`.
  - Drop the allowlist line.
  - Fix the comment at `packages/audio-cpp/src/runtime.ts:1`. The codemod rewrites it to say `L3 release` workflow, but it means upstream's workflow.
