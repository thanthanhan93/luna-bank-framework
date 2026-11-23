# Orca dispatch through a pstack extension playbook

Settled with the owner on 2026-11-22 (session log `work/luna-bank-framework/log/2026-11-22-1210-orca-dispatch-playbook-direction.md`).
Tasks: backlog item `orca-dispatch-playbook`.

## Goal

The owner runs pstack (poteto-mode) as the one workflow on every CLI, and routes chosen roles to other CLIs through Orca, without a separate lead mode and without forking pstack.

## Layers

- **pstack (unchanged).** poteto-mode is the lead: it picks a playbook, keeps the todo list, delegates, reviews and opens the PR; the owner merges.
- **Adapters in `pstack/` of this repo.** `bank setup` places each where pstack looks.
  - `pstack/bank.md`: extension playbook, linked to `~/.agents/playbooks/bank.md` (`bin/feature/setup.mjs:184`).
  - `pstack/orca.md` (new): extension playbook for cross-CLI dispatch, linked the same way.
  - `pstack/models.md`: source of the per-CLI sheets `pstack-models.md` (`bin/feature/setup.mjs:225-234`) plus the preset table.
  - `pstack/version` (new): the pinned pstack version.
- **Extension playbooks load only by prose.** poteto-mode reads `.agents/playbooks/` and `~/.agents/playbooks/` because `SKILL.md:117` tells it to; no hook loads them; they act only while poteto-mode runs.

## Two kinds of role

- **pstack roles** (feature, bug-fix, interrogate reviewers, ...) pick the model inside the running CLI from that CLI's sheet.
- **Our roles** (implementer, reviewer) plus a **preset** pick which CLI gets the work; only `orca.md` reads the preset table.
- An Orca worker is a full session on its CLI with its own pstack and sheet, so pstack roles need no definition in the preset.

## Decisions

- **No lead mode.** `agents/lead.md` is removed after a consumer check; CLAUDE.md Orchestration shrinks to pointers.
- **`orca.md` extends** feature, bug-fix, refactoring and perf-issue with one conditional `**In**` item per delegate step (`feature.md:12`, `bug-fix.md:11`, `refactoring.md:13`, `perf-issue.md:17`): when the preset sends the role to another CLI, start an Orca worker with the `orchestration` skill; otherwise keep the bundled step.
- **Option A.** In-session delegate and review steps keep `pstack:poteto-agent`; `comment-sicko` (via `no-comments`) and the two thermo-nuclear agents (via `/thermos`) stay. Option B (our agents replace poteto-agent in-session) is parked on item `own-agents-under-poteto-mode`.
- **Preset, not profile.** `cheap`, `cross-family`, `claude-only` are presets: how Orca routes across CLIs. "Profile" is reserved for a future Hermes-style agent with its own memory and skills.
- **Effort is set by the owner in the sheet cell, never changed by the agent.** Syntax per CLI: claude `@level`; opencode `#variant` inside the model id (variants `low`, `high`, `max`); agy suffix in the model name. On Orca dispatch, claude `@level` becomes `--effort`; opencode keeps `#variant` in `--model` with no `--effort`. `pstack/bank.md` gets a line forbidding effort changes.
  - Amended 2026-11-23: this clause is reversed by [2026-11-23-orchestrator-picks-model-tier.md](2026-11-23-orchestrator-picks-model-tier.md) — the orchestrator picks the effort per unit (default `medium`; opencode: the model's default variant), the model stays the cell's. See ADR 0045.
- **Reviewer and escalation rows.** Reviewer: claude `opus`, opencode `jet-executor/glm-5p3`, agy `gemini-4-neon-high`. Escalation after two failed reviews: the implementer re-run on agy argon; the rule moves from `agents/lead.md` into `orca.md`.
- **pstack pinned.** `bank setup` installs or updates the version in `pstack/version` on Claude, opencode and agy, and runs `check-playbooks.mjs` first.

## Evidence

- poteto-mode delegate default `pstack:poteto-agent`: pstack 0.9.146 `skills/poteto-mode/SKILL.md:91`.
- opencode subagent has no effort field, uses `model#variant`: `references/opencode-tools.md:23-26`.
- agy `invoke_subagent` Model takes `inherit`, `flash_lite`, `flash`, `pro`: `references/agy-tools.md:41`.
- Orca `worker-start` rejects `--effort` for OpenCode: `orca orchestration worker-start --help`.
- agy has no plugin installed: `agy plugin list`, 2026-11-22.
- opencode loads `github:michael-denyer/pstack-claude#main`: `~/.config/opencode/opencode.json:1333`.
