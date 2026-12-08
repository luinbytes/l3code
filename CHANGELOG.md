# Changelog

What's new in L3 Code. The first part of each section is for everyone; "Technical notes" is for developers.

## Unreleased

- You can now nudge a thread that is already working. Send it a message and choose whether it waits its turn, steers the work in progress, or restarts, instead of your message always waiting until the thread finishes.

### Technical notes

- `l3 thread send --mode <auto|queue|steer|restart>` passes the mode through to the `l3_thread_send` tool. Default is `queue` (unchanged behaviour). See `docs/user/outside-agents.md`.
