# Changelog

What's new in L3 Code. The first part of each section is for everyone; "Technical notes" is for developers.

## Unreleased

- New (Labs): pop a thread out into its own desktop window. Turn it on in Settings > Labs.
- New (Labs, experimental): group related threads across projects and machines. Pin groups, and right-click a group to open its menu.
- New: a subagents panel shows what each subagent is doing, and you can open a subagent's parent or child thread in the side panel.
- New: add a provider straight from the model picker.
- New: on mobile, select several threads at once to settle, snooze or triage them, and take a photo from the attachment menu. Streaming haptics are now off by default.
- New: external MCP clients can force-stop a stuck run, and a background wait that needs you now shows Input.
- New: the desktop app can load a custom frontend from a build folder or a Vite dev server.
- Fixed: about 500 smaller fixes from upstream T3 Code.
- New: `l3 thread send` now takes a `--mode` flag, so you and your agents can choose `queue` (leave the message for the next turn) or `steer` (feed it into the turn already running), with no patched builds needed.
- Fixed: issues closed by a pull request now close when that work reaches a release, instead of staying open.
- New: the prompt improver can run on its own when you send a message, so you no longer have to press the pencil each time. Turn it on in Settings > Chat > Improve prompts automatically before sending. Send shows a spinner while the prompt improves, even with the composer collapsed. The setting is off by default. If improving fails, your message is sent as you wrote it. Clearing the draft while it improves frees Send for your next message.
- New: the phone app can now improve prompts automatically before sending, for existing threads and new tasks. Turn it on in Settings > Chat > Improve prompts automatically before sending. It is off by default, and if improving fails or takes too long, your message is sent as you wrote it.

### Technical notes

- Synced upstream T3 Code to `58fad7a4a9f1`. Upstream T3 Connect direct pairing, hosted browser trace upload and agent feedback tooling were not carried, since L3 removes those services. See the sync PR for the full resolution notes.
- `l3 workflow list` and `runs()` now page past 500 runs.
- Synced the shared workflow files from luinbytes/workflow.
- `l3 thread send --mode <auto|queue|steer|restart>` passes the mode through to the `l3_thread_send` tool. Default is `queue` (unchanged behaviour). See `docs/user/outside-agents.md`.
- `promote-nightly.yml` lists the nightly PRs in the promotion PR body and repeats their closing keywords (`Closes #N`), because GitHub only acts on keywords in PRs merged into the default branch. The body is rewritten on each run while the promotion PR is open.
- CI gives the server test step 15 minutes and the `test-server` job 35 minutes so shards can finish when apt mirrors are slow during setup.
- New client setting `autoImprovePromptOnSend` (default `false`). The web composer owns Improve prompt runs in `useComposerPromptImprovement` (the button only shows its state), so a send still waits on a run while the footer is collapsed. A send runs `improveBeforeSend`, settled by `settlePromptImprovement` in `@l3tools/client-runtime/prompt-improvement` with a 30 s bound, then re-enters `submitComposer` once with `afterImprovement`, resolving the dispatch mode again from the held send modifier at that point. Drafts that start with any `/word` (`isPromptCommand`, which also covers provider commands such as OpenCode's `/review.docs`), pending-question answers and queued-message edits are sent as written, and a rewrite that would read as a command is discarded. A draft switch, a new approval, or an empty draft ends the run immediately and discards any late rewrite. A Send supersedes a manual Improve prompt run, and a manual run still ends when its button unmounts.
- Both web composer layouts reuse the primary Send busy state while a send waits on prompt improvement.
- Mobile stores the toggle as the device preference `autoImprovePromptOnSend` (default off) next to `followUpBehavior`, since mobile does not read web `ClientSettings`. `useComposerPromptImprovement` in `apps/mobile/src/features/threads/ComposerImprovePromptButton.tsx` now owns manual and send runs. `ThreadComposer` (which also serves the new-task screen) holds Send with "Improving prompt…" and re-sends once from the next render, so the send sees current thread state. It skips queued-message edits, approval redirects and `isPromptCommand` drafts; a blur, draft switch or new approval drops the run without sending.
