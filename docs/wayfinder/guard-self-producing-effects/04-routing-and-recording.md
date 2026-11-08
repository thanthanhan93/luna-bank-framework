---
label: wayfinder:grilling
blocked-by: 02-fix-semantics, 06-cli-effect-parity-verify
priority: 3
---
## Question

Routing and recording per CLI:

- `PATHS` cells for the revived effect: opencode after-tool restored; what claude and pi get at after-tool (and whether stdout folds into the reply there).
- Adapter change: opencode `tool.execute.after` hook calling the engine, reply dropped by design.
- Fire recording: `ran` as a first-class outcome instead of "error" when no message channel exists; what the guard table counts.

## Scope (user 2026-11-06)

Claude Code first: "gác opencode/pi lại tới khi làm xong claude trước. cái nào cần chốt cho pi/opencode thì cứ open".

## Open for opencode and pi (parked until Claude is done)

- opencode adapter routes: after-tool block and inject (`tool.execute.after`), pre-compact block, before-tool inject (`e.system`), prompt-submit inject (`e.prompt.text`), turn-end (`session.synthetic`).
- pi adapter routes: after-tool block (`{isError:true}` + text), before-tool inject (`sendMessage` steer).
- Turn-end timing: Claude continues the same run, opencode and pi act on the next turn; accept the difference or not.
- Prompt-submit block on opencode and pi loses its reason: record as CLI limit.
- `script` cell and stderr channel on opencode and pi.
- Not probed: pi pre-compact block.
- Tool-call cap on opencode: adapter adds `agent_id`, `agent_type` for child sessions.

## Resolution (closed 2026-11-08)

Superseded: a guard only changes agent behaviour, so running a command is not a guard effect (see map Decisions so far). The engine rework went through `docs/proposals/2026-11-06-guard-engine-v2.md` (backlog `feat-guard-engine-v2`).
