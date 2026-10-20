# Proposal: protocol.md cleanup (spec conflicts, log bullet size)

- **Status:** accepted 2026-10-19; implemented.
- **Date:** 2026-10-19
- **Source:** discussion with the user 2026-10-19.

## Problem
User: "docs/spec/memory/protocol.md là bộ luật chung cho bank. Tôi muốn cải thiện nó" 2026-10-19.
`protocol.md` is injected first at every SessionStart (`bin/bank.mjs:376-380`), counted in `RULES_MAX` (`bin/bank.mjs:9-11,667`).
Two lines conflict with the spec:
- `protocol.md:5` tells agents to look up uncurated logs `work/<project>/log/`; `docs/spec/memory/README.md:57` says logs are "only read by the curator".
- `protocol.md:11` says "Never edit `rules/`"; `docs/spec/memory/curator.md:70` has the curator write `rules/` on `y`.
`protocol.md:9` packs log format, backlog format, handoff path and claim/done into one bullet of about 6 sentences.

## Decisions
1. Agents do not read logs at lookup: drop "and uncurated logs `work/<project>/log/`" from `protocol.md:5`; `README.md:57` stays.
   Agents still need the log path to write their log; `protocol.md:9` keeps it.
   Risk: work since the last `/curate` is invisible at lookup unless carried by a backlog Todo or handoff (both injected).
2. `protocol.md:11`: "Never edit `rules/`" becomes "Never edit `rules/` outside `/curate`", matching `curator.md:70`.
3. `protocol.md:9` splits into 3 short bullets: write the log (path, ≤30 lines, one per session, 5 headings, evidence), update the claimed backlog item Todo (item format), claim/done.
   Handoff-only text (handoff doc path, "`/handoff` also sets `Handoff:`") is dropped; `agent-skills/handoff/SKILL.md:12,14` holds it.
   Log format stays in the protocol: it is re-injected after /compact (`bin/bank.mjs:376-379`, `hooks/hooks.json`), skill text is not (`knowledge/global/claude-code-instruction-persistence.md:6-7`).
   Rejected B (log format only in the `log` skill, drop its `disable-model-invocation`): model-invocable skills rarely fire (`knowledge/global/claude-code-skill-loading.md:10`), and no skill holds claim/done or the backlog item format.
   B would win if an eval showed logs written via the skill match C on heading order, with skills installed and after /compact.
   Eval `rule-4` does not measure this: it injects its own fixture rule and checks only that a log file exists (`eval/questions.mjs:93-96`); the eval tool list has no `Skill` (`eval/run.mjs:11`).
4. `agent-skills/handoff/SKILL.md:10` pointed to `agent-skills/log/SKILL.md`, a repo-relative path that does not resolve from other repos; it now names the `log` skill.
