# Proposal: closed logs skip the curate wait

- **Status:** accepted 2026-10-20; spec edited, implemented.
- **Date:** 2026-10-20
- **Source:** discussion with the user 2026-10-20.

## Problem
User: "hiện tại có cách nào đóng session ko để phần log có thể đc curate luôn?" 2026-10-20.
No command or mechanism marks a session closed.
`curate prep` skips a log modified in the last 45 minutes and a stub whose transcript changed in the last hour (`bin/bank.mjs:12,144,169`).
No flag overrides this; `--all` only widens to all projects (`bin/bank.mjs:840`).
The wait exists because session end is not detectable (`docs/spec/memory/curator.md:11`): `SessionEnd` misses crash/kill, and `claude --resume` revives a session (`knowledge/global/claude-code-hooks-plugin-facts.md:15`).
So a user who writes the log and exits waits about 45 minutes before `/curate` takes it.

## Decisions
1. Frontmatter marker `closed: <ISO timestamp>` on a session log.
   `curate prep` takes a log with `closed` at once when its mtime is not newer than `closed` (a few seconds tolerance for the write that sets it).
   A log edited after `closed` (resumed session) falls back to the 45-minute rule; no reset of the marker is needed.
   Curation stays manual (ADR 0032): the marker removes only the wait.
2. Claude Code: the `SessionEnd` hook (`/exit`, `/clear`, `/new`) sets `closed` on the log that the session wrote.
   `log-stub` already finds that log (`docs/spec/memory/adapters.md:14`); the same run sets the marker.
   A plain stub at `SessionEnd` gets the same marker, so its 1-hour transcript wait is skipped too.
   A killed process sets nothing and keeps today's waits.
3. `/log final`: the `log` skill writes or updates the log and sets `closed`.
   For opencode (no session-end event, `docs/spec/memory/adapters.md:51`) and for curating before leaving a Claude session.
   Work after `/log final` that edits the log falls back to the wait (decision 1).
4. One helper in `bin/bank.mjs` sets the marker; the hook and the skill both call it, so one rule covers both paths.

Rejected:
- `/final-log` as a new skill: duplicates `log`; an argument on `log` does the same.
- Auto-curate at session end: contradicts ADR 0032 (manual curation) and runs an LLM on every exit.
- `/curate --now` ignoring the wait: cannot tell a finished log from one a live session is still writing.

## Findings
Source: https://code.claude.com/docs/en/hooks.
- `SessionEnd` documented reasons: clear, resume, logout, prompt_input_exit, other. `/new` and Ctrl+C are not named, so the marker is set for any reason.
- Default hook budget is 1.5s and a hook cannot block; the hooks run under 125ms, so no timeout change.
- Tolerance decided 5s by the user 2026-10-20 (`CLOSED_TOLERANCE`).
- Still unverified empirically: the kill path, `/clear` ordering vs `SessionStart`, `session_id` change on `/clear`.

## Spec edits done
- `docs/spec/memory/curator.md`: closed logs skip the wait.
- `docs/spec/memory/adapters.md`: `log-stub` sets `closed` at `SessionEnd`; `log-close` command.
- `docs/spec/memory/README.md`: log frontmatter `closed`.
- `agent-skills/log/SKILL.md`: `final` argument.
