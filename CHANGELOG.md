# Changelog

What's new in L3 Code. The first part of each section is for everyone; "Technical notes" is for developers.

## Unreleased

- New: `l3 thread send` now takes a `--mode` flag, so you and your agents can choose `queue` (leave the message for the next turn) or `steer` (feed it into the turn already running), with no patched builds needed.
- Fixed: issues closed by a pull request now close when that work reaches a release, instead of staying open.

### Technical notes

- Synced the shared workflow files from luinbytes/workflow.
- `l3 thread send --mode <auto|queue|steer|restart>` passes the mode through to the `l3_thread_send` tool. Default is `queue` (unchanged behaviour). See `docs/user/outside-agents.md`.
- `promote-nightly.yml` lists the nightly PRs in the promotion PR body and repeats their closing keywords (`Closes #N`), because GitHub only acts on keywords in PRs merged into the default branch. The body is rewritten on each run while the promotion PR is open.
- CI gives the server test step 15 minutes and the `test-server` job 35 minutes so shards can finish when apt mirrors are slow during setup.
