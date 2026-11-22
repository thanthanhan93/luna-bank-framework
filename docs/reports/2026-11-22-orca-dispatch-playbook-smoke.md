# Orca dispatch playbook smoke

The smoke checks that poteto-mode reads the Orca playbook and starts an Antigravity implementer for the cheap preset.

## Environment

The branch uses pstack 0.9.146 and an isolated temporary HOME for bank setup and the Claude session.
The worker ran in the existing item worktree with the host's Antigravity account.
Setup installed pstack plugins in the temporary HOME, not the real HOME.

## Observations

- `node bin/bank.mjs setup` succeeded on a repeat run with temporary HOME and installed pstack 0.9.146 for Antigravity after creating the temporary `.gemini` directory.
- Claude invoked `pstack:poteto-mode`, read `pstack/orca.md`, and ran `check-playbooks.mjs`; its reported output said all project playbooks matched, but the smoke did not capture the check's exit status.
- Claude dispatched Orca worker `ctx_4f94a6abcb2f` using `antigravity` and `gemini-4-hydrogen-high`, without `--effort`.
- The worker completed its read-only branch check; this demonstrates dispatch but does not test a code-writing implementation.
- Orca worker `ctx_3ee8c8ce8f88` reported `OPENCODE_CONFIG_CONTENT` containing `jet-executor/glm-5p3-flash#high`.
- Antigravity with the real HOME reported no pstack plugin and did not read the home Orca playbook.
- Antigravity with temporary HOME could not run the live probe because authentication timed out; its installed plugin was confirmed by `agy plugin list --json`.
- A real-HOME Antigravity probe hit a quota limit; the account was switched and the retry completed.

## Limits

The smoke explicitly directed Claude to use the temporary HOME playbooks and start the worker.
It therefore does not establish unprompted discovery or autonomous delegation on a normal feature task.
The Antigravity pstack playbook-loading probe was not run successfully in an authenticated isolated HOME.
A symlink to the existing credential-user-scope file did not supply authentication, and the temporary HOME was removed.
The probe must establish that Antigravity loads the pinned pstack plugin, reads the home Orca playbook, and uses the preset model without changing its effort.
After arranging an authorized isolated HOME with pstack installed and working authentication, run:

```sh
HOME="$ISOLATED_HOME" agy \
  --model gemini-4-hydrogen-high \
  --dangerously-skip-permissions \
  --print 'Invoke /poteto-mode for a small feature. Do not edit files or spawn agents. Report whether the pstack plugin loads, whether ~/.agents/playbooks/orca.md is read, and the model and effort flags for the cheap preset.' \
  --output-format json
```
