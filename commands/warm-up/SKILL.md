---
name: warm-up
description: Use when the user asks to warm up, ping, or check which Claude role models (role-lead, role-strong, role-standard, role-fast, role-specialist) are alive or dead. Calls each role once with a one-word prompt and reports per-role status.
disable-model-invocation: true
---

# Warm-up: ping each role model

When the user asks to warm up or check the role models, call each role once and report alive or dead per role.

Roles are the model names in `modelPicker` of `~/.claude/settings.json`: `role-lead[1m]`, `role-strong[1m]`, `role-standard[1m]`, `role-fast`, `role-specialist[1m]`.

- Run each role one at a time, not in parallel: a burst of calls hides which role fails.
- Quote each model name: `[1m]` is a zsh glob pattern, and an unquoted name fails to match.
- Alive: exit code 0 and the reply contains `OK`.
- Dead: any other result. Report the first line of the error.

Run:

```bash
for m in 'role-lead[1m]' 'role-strong[1m]' 'role-standard[1m]' 'role-fast' 'role-specialist[1m]'; do
  out=$(claude -p --model "$m" --tools "" --no-session-persistence --setting-sources project,local "Reply with OK." 2>&1)
  rc=$?
  printf '%s rc=%s %s\n' "$m" "$rc" "$(printf '%s' "$out" | head -1)"
done
```

Report one table: role | status (alive or dead) | first error line when dead.
