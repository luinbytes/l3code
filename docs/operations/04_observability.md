# Observability

Server observability has two outputs: pretty stdout logs and a local NDJSON trace file (always on).

Whether stdout is persisted depends on the launcher:

- Terminal (`l3`, `vp run dev`): not persisted.
- Boot service (launchd, systemd, or Windows Task Scheduler): stdout and stderr append to `<logs>/boot-service.log`. On Windows, Task Scheduler passes `--log-file` to the launcher.
- SSH-managed launch: `~/.l3/ssh-launch/<state>/server.log`.
- Desktop: buffered child output is written only when the backend fails: `<desktop logs>/server-child.log` for the primary backend, or `server-child-<sanitized-instance-id>.log` for secondary backends such as WSL.

## Local traces and event-loop stalls

Default trace paths (`server.trace.ndjson`):

- Production / explicit `--home-dir` / `L3CODE_HOME`: `<home>/userdata/logs/server.trace.ndjson`
- Linked worktree dev run: `<worktree>/.l3/userdata/logs/server.trace.ndjson`
- Non-worktree dev run: `~/.l3/dev/logs/server.trace.ndjson`

Summarize counts, rates, and latency percentiles offline (even while a server is stalled or stopped):

```sh
l3 trace summary --since 30m --limit 40
# Set L3CODE_TRACE_FILE=/path/to/server.trace.ndjson for dev or copied traces
```

Logs emitted inside an active span (`Effect.log*`) attach as span events.

Event-loop stalls (>2 s) write `server.eventLoop.stall` spans and append to `event-loop-stalls.ndjson` beside the trace file. SQLite spans carry `db.connection` (`writer`/`reader`) and `db.lock_wait_ms` (queue wait off the event loop—subtract it before blaming query speed). Metrics live only in-process.

At trace level Info or above (the default), with timing enabled, the local server file samples routine spans: SQLite, workflow runs (step code, retry schedules, cleanup and the agent threads a run starts are excluded; spans an author adds in the workflow body itself are sampled), and spans marked with `routineSpan` from `@l3tools/shared/observability` (high-volume lookups and sweeps). A routine span that succeeds in under 10 ms without events is kept only when its own span ID ends in `00` (about one in 256). The key is per span, not per trace or parent, because background fibers share the server's boot trace and recurring ticks reuse one parent span. Counts and averages for these spans in the local file and Settings → Diagnostics are therefore a biased sample. `L3CODE_TRACE_MIN_LEVEL=Debug` keeps everything.

## Trace configuration

- **Trace tuning:** `L3CODE_TRACE_FILE`, `L3CODE_TRACE_MAX_BYTES`, `L3CODE_TRACE_MAX_FILES`, `L3CODE_TRACE_MIN_LEVEL`, `L3CODE_TRACE_TIMING_ENABLED`.
- **Instrumentation rules:** Trace operation boundaries via `Effect.fn("Service.operation")` (see [Effect services](../internals/02_effect-services.md)). Put high-cardinality IDs/paths on span attributes, never on metric labels.

## Heap snapshots

On macOS and Linux (not Windows), send `SIGUSR2` to the server PID from `server-runtime.json` (in the server's state dir beside `logs/`) to write `<logsDir>/server-<pid>-<timestamp>.heapsnapshot` for Chrome DevTools Memory tab:

```sh
pid="$(jq .pid "${L3CODE_HOME:-$HOME/.l3}/userdata/server-runtime.json")"
ps -p "$pid" -o command=   # verify it is the L3 server—never signal desktop or launcher
kill -USR2 "$pid"
```

- Writing pauses the server (up to a minute+ on large heaps) and needs roughly as much free RAM as the heap—send once, and avoid on a swapping host.
- Snapshots contain tokens, secrets, and thread content. Never share them publicly, and delete them manually when finished.
