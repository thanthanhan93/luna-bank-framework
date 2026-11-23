# Specs as behaviour contracts

Source: decision of the user 2026-11-23 (session on spec drift after the pstack, adapter and Orca integration).

## Problem

An audit of `docs/spec/` on 2026-11-23 found two failure modes:
- `docs/spec/orchestrate/README.md` cites a skill family archived in commit 9fc571ed; most of its rows restate prompt text that now lives in `pstack/` and `protocol/backlog.md`.
- `docs/spec/memory/` mostly matches behaviour, but ~470 lines carry `path:line` cites (grep `\.mjs:[0-9]`), most stale after refactors.

Cause: `agent-skills/utility/project-standard/SKILL.md` criterion "True" required each failure behaviour to cite `path:line`, which conflicts with its own "Behaviour only: no internals (code)".
The spec became an as-built description of code (a long-form map), and it could not be written before code.

## Decision

A spec is a behaviour contract. Each file holds, in order:

1. **Purpose**: one sentence pointing to the goal in `docs/goals.md`.
2. **Terms**: terms specific to the component; shared terms point to `protocol/glossary.md`.
3. **Owners**: normative files that define running behaviour (`protocol/`, `pstack/`, `agents/`, `agent-skills/`); the spec points to them, never restates them.
4. **Interfaces**: what the whole component reads from and writes to each other part.
5. **Steps**: per step a Trigger/Input line and one table: Input | Condition (`normal` first, then each failure) | Observable result | On failure (state left, what resumes it, what the user sees) | Proven by.
6. **Invariants**: what holds at every step, each with Proven by.
7. **Reference**: informative context only (ADRs, proposals, map).
8. **Open**: "code versus intent" (the only place a `path:line` appears) and "undecided".

Proven by takes one of: `test: <file> "<test name>"`, `prompt: <file> § <heading>`, `none`.
Constants are named, never valued; code paths, function names and output formats other parts do not parse stay out.

## Options considered

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| Behaviour contract proven by tests (chosen) | No code cites; each row names its proof | Writable before code; refactor-proof | Exposes untested steps |
| Keep structure, cite symbols | Swap `path:line` for function names | Small edit | Still a code description; still long |
| Drop specs, map + tests only | Map locates, tests hold behaviour | Fewest docs | Loses readable failure behaviour |

## Review findings applied

- No separate "Untested" list: grep `Proven by` for `none` or `prompt`; one source.
- The happy path is the `normal` row of each step table, so it carries Proven by too.
- Owners is normative, Reference is informative; code is not an owner (code behaviour is proven by `test:`); no merged variant for small components.
- Interfaces precede Steps; Interfaces bound the whole component, Trigger/Input bound one step.

## Plan

1. Edit `agent-skills/utility/project-standard/SKILL.md` Spec section to this structure.
2. Rewrite every spec under `docs/spec/` (orchestrate, memory, audit, code-index, practices) to it; fix stale citers found by the audit (`docs/map.md`, `docs/project-index.md`, ADR 0042 status).

ADR: not needed: reversible (a doc-standard edit with no data migration) and not surprising once this proposal is read.
