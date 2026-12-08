# Changelog

What's new in L3 Code. The first part of each section is for everyone; "Technical notes" is for developers.

## Unreleased

- New: `l3 thread send` now takes a `--mode` flag, so you and your agents can choose `queue` (leave the message for the next turn) or `steer` (feed it into the turn already running), with no patched builds needed.

### Technical notes

- Synced the shared workflow files from luinbytes/workflow.
- `l3 thread send --mode <auto|queue|steer|restart>` passes the mode through to the `l3_thread_send` tool. Default is `queue` (unchanged behaviour). See `docs/user/outside-agents.md`.
- CI gives the server test step 15 minutes and the `test-server` job 35 minutes so shards can finish when apt mirrors are slow during setup.
