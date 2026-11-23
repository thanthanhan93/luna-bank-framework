# Orchestrator picks per-unit effort; model stays fixed per role

Owner settled the direction on 2026-11-23 (session log `work/luna-bank-framework/log/2026-11-23-*-orchestrator-picks-model-tier*`). Tasks: backlog item `orchestrator-picks-model-tier`.
This reverses one clause of [2026-11-22-orca-dispatch-design-proposal.md](2026-11-22-orca-dispatch-design-proposal.md): "Effort is set by the owner in the sheet cell, never changed by the agent" (line 32).

## Goal

Every spawn or Orca dispatch (in-session delegate, Orca worker, reviewer, escalation) runs on its role's fixed model from `pstack/models.md` at an effort the orchestrator chose per unit.
Preset stays `cheap`.
Each effort choice is recorded with its reason.
Verified by a live run on OpenCode.

## Owner answers (2026-11-23)

- Keep the default preset `cheap`; the orchestrator decides the model tier (effort) per unit.
- The orchestrator may change effort; the default is `medium`.
- Scope is all orchestration and model use, in-session delegates included, not only Orca dispatch.
- On opencode the default effort is the model's default variant: pass the bare `provider/model` with no `#variant`. `jet-executor/glm-5p3` and `glm-5p3-flash` define variants `low|high|max` only, no `medium` (`~/.config/opencode/opencode.json:430-480`).
- For now the orchestrator chooses effort only; the model stays fixed per role ("Tạm thời chỉ cho chọn EFORTS thôi Cố định model thôi"). Per-unit model choice is out of scope.
- Verify with a live run on OpenCode.

## Options

| option | what it does | gain | cost/risk |
| --- | --- | --- | --- |
| A: keep effort locked in cells (status quo) | every unit runs the cell's fixed variant | zero code change | routine work overpays; hard work underpays |
| B: orchestrator picks effort, model fixed (chosen) | cells hold bare models; default effort row `medium`; per-unit choice recorded | effort matches the job on every unit | agent can overspend; bounded by default and recorded reason |
| C: orchestrator picks model and effort | per-unit model selection too | best fit per unit | no menu path in the sheets; parked by owner |

## Decision

1. `pstack/models.md` Models cells hold the model only: claude without `@level`, opencode without `#variant`, agy base name without suffix.
2. The `default effort` row holds `medium` for claude and agy; the opencode cell stays `-` (no sheet line).
3. The orchestrator picks the effort per unit, starting from the default effort row, per poteto-mode SKILL.md "Match the model to the job" (raise one step, up to xhigh, for the hardest or subtlest work; lower for routine work).
4. Dispatch syntax: claude `--effort <level>`; opencode `#variant` inside the model id, default the bare model; agy the exact full id `<base>-<level>`, default `-medium` (`agy models` lists the suffixed ids).
5. Each choice is recorded as one `DEFAULT:` bank backlog comment with its reason.
6. pstack itself is unchanged: poteto-mode already matches effort to the job per call (SKILL.md:99,130-132). This repo's `pstack/bank.md:9` and `pstack/orca.md:11`, which forbade it, are edited.
7. `bin/entity/pstack-models.mjs` lint flags effort suffixes in Models role cells, so the table keeps the new shape; `bank setup` regenerates the three sheets from it.

## Reversal and risk

The 2026-11-22 clause fixed effort in the sheet cell so the owner controlled spend.
The owner found it too rigid: the orchestrator used the fixed cell without judging the unit ("pstack models hiện tại đang cứng nhắc").
Risk accepted: an agent can spend more than the owner would on one unit.
Bound: the default `medium`, the preset `cheap`, and one recorded reason per choice.

ADR: [docs/adr/0045-orchestrator-picks-per-unit-effort.md](../adr/0045-orchestrator-picks-per-unit-effort.md)
