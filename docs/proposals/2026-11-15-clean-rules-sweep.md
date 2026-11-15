# Clean-rules sweep: global and luna-bank-framework (2026-11-15)

Scope: `rules/global/`, `skills/global/`, `rules/luna-bank-framework/`, `skills/luna-bank-framework/` in the bank.
Read-only sweep by two researcher agents; chars-saved figures are their estimates, not measured.
Measured by `bank check`: `rules/global` 11537 chars (warn 10000); skill descriptions 12731 chars (budget 8000); project session-start load 46473 chars (warn 45000).
Verified in the main session: P-X1 (`bin/paths.mjs` missing); all other rows are agent findings not yet re-opened.
Status: awaiting owner approval; nothing edited.

## Global

| id | type | file:line | finding | recommendation | est. saved |
|---|---|---|---|---|---|
| G-C1 | check | rules/global/shell-pitfalls-in-scripts.md:9-10 | `\| tail` on test runs and bare `grep -c` are visible in the Bash input | PreToolUse Bash guard; then drop lines 9-10 | 250 |
| G-C2 | check | rules/global/delegate-bulk-reading.md:10 | "stop at the sixth call" is a counter | stateful Read-count guard like `tool-cap-warn`; drop line 10 | 70 |
| G-C3 | check | rules/global/stop-on-user-order-over-goal-hook.md:6-9 | goal hook could read a recorded stop order (hook code not read) | check in goal hook; rule becomes guard message | 540 |
| G-D1 | duplicate | rules/global/batch-independent-tool-calls.md:7 | restates the harness system prompt | delete rule | 283 |
| G-D2 | duplicate | rules/global/delegate-bulk-reading.md:6-10 | same trigger and outcome as `~/.claude/CLAUDE.md` Context hygiene | one owner; cut the other | 300 |
| G-D3 | duplicate | rules/global/present-decisions.md:9 | "is the problem real" overlaps respond-to-work-failures:8,10 | keep in rule; skill cites it | 120 |
| G-X1 | conflict | skills/global/redesign/SKILL.md:4 | `source:` is a bare path, not a witness | cite quote or `path:line` | 70 |
| G-X2 | conflict | rules/global/agent-reported-metrics.md:2 | `/tmp/...:59` witness is temporary | keep only the 2026-11-12 quote | 40 |
| G-X3 | conflict | rules/global/audit-findings-read-the-site.md:2 | `bin/infra/git.mjs:8` names no repo | prefix repo name | 0 |
| G-P1 | compress | rules/global/present-decisions.md:2 | `source:` 772 chars, 10 quotes | keep 2-3 | 550 |
| G-P2 | compress | rules/global/present-decisions.md:6-30 | ~2.3k body mixes table, label, reviewer mechanics | move mechanics to a present-options skill | 1200 |
| G-P3 | compress | skills/global/editing-agent-files/SKILL.md:4 | `source:` 1238 chars | prune to 2-3 witnesses | 1000 |
| G-P4 | compress | rules/global/open-with-current-state.md:2,4 | `source:` 647; `summary:` 125 chars | trim; summary ≤80 | 500 |
| G-P5 | compress | rules/global/anchor-refinements-to-the-goal.md:2,4 | `source:` 495; `summary:` 103 | trim; summary ≤80 | 350 |
| G-P6 | compress | rules/global/hold-until-go-ahead.md:2 | `source:` 479 with migration notes | keep 2 quotes | 350 |
| G-P7 | compress | rules/global/shell-pitfalls-in-scripts.md:2 | `source:` 445, 5 witnesses | one per line | 150 |
| G-P8 | compress | rules/global/{confirm-project-mismatch,probe-cli-behaviour-before-stating,ready-to-merge-claim,triage-buckets-say-no-decision}.md:4 | `summary:` 86-96 chars | ≤80 | 50 |
| G-P9 | compress | rules/global/pushback.md:1-4 | no `summary:`; "critics sonnet+opus" not a witness | add summary; drop witness | 30 |
| G-M1 | demote | rules/global/present-design-recaps-as-complete-ideas.md:6 | fails condition 4: "user asks what was decided" is a skill moment | fold into settle-decision or learned skill | 788 |
| G-M2 | demote | rules/global/triage-buckets-say-no-decision.md:6 | fails condition 4: moment sits in review/report flows | fold into clean-rules / code-review report step | 460 |
| G-M3 | demote | rules/global/compare-systems-objectively.md:6 | fails condition 4: comparison is a named moment | learned skill or redesign | 606 |
| G-F1 | fold | skills/global/checkpoint-long-running-subagent/SKILL.md:7-11 | moment: briefing a subagent | fold into delegate-to-subagent | 890 |
| G-F2 | fold | skills/global/wait-for-delegated-agents/SKILL.md:7-10 | moment: watching an agent | fold into delegate-to-subagent | 740 |
| G-F3 | fold | skills/global/minimal-log-housekeeping/SKILL.md:7-10 | moment: writing the log | fold into `log` skill | 520 |

## luna-bank-framework

| id | type | file:line | finding | recommendation | est. saved |
|---|---|---|---|---|---|
| P-C1 | check | rules/luna-bank-framework/use-local-today-in-tests.md:6 | condition is a grep pattern; no lint exists | test/lint rejecting `toISOString().slice` in tests; delete rule | 340 |
| P-C2 | check | rules/luna-bank-framework/get-merge-approval.md:6 | `gh pr merge` without approval is detectable | block guard; keep rule until fixtures pass | 0 |
| P-C3 | check | skills/luna-bank-framework/raise-stale-values-with-timeouts/SKILL.md:7 | already enforced by `driver.test.mjs` | drop line 7 | 150 |
| P-X1 | conflict | rules/luna-bank-framework/no-fixed-short-timeouts.md:8 | cites `bin/paths.mjs`, which does not exist (verified) | find the real constant owner; fix path | 0 |
| P-X2 | conflict | skills/luna-bank-framework/curate-audit-read-apply-and-drafts/SKILL.md:4 | `source:` is a `.cache` artifact | replace with log or commit witness | 0 |
| P-X3 | conflict | rules/luna-bank-framework/stage-fixture-evidence.md:2 | source log may be archived (unchecked) | check path; update | 0 |
| P-P1 | compress | skills/luna-bank-framework/check-consumers-before-removal/SKILL.md:3-4 | description ~250 chars, 5 sources | trigger + "check every consumer"; 2 sources | 500 |
| P-P2 | compress | skills/luna-bank-framework/check-consumers-before-removal/SKILL.md:10-17 | lines 16-17 repeat line 13 | merge rg lines | 400 |
| P-P3 | compress | skills/luna-bank-framework/wayfinder-maps-in-repo-docs/SKILL.md:3 | description >200 chars | shorten (body: see P-F4) | 100 |
| P-P4 | compress | rules/luna-bank-framework/verify-before-user-decision.md:2-3 | `summary:` ~95; 3 sources | summary ≤80; prune one | 120 |
| P-P5 | compress | skills/luna-bank-framework/smoke-skill-edit-headless/SKILL.md:3 | description lists 6 steps | trigger + "replay headless with a control" | 120 |
| P-M1 | demote | rules/luna-bank-framework/stage-fixture-evidence.md:6 | fails condition 1: writing a fixture is an action moment | learned skill or eval guidance | 300 |
| P-M2 | demote | rules/luna-bank-framework/no-fixed-short-timeouts.md:6 | fails condition 4; overlaps raise-stale-values-with-timeouts | merge into one "changing a timeout" skill | 580 |
| P-M3 | demote | rules/luna-bank-framework/use-local-today-in-tests.md:6 | fails condition 1 | retire with P-C1 | - |
| P-F1 | fold | skills/luna-bank-framework/orchestrate-planning-model-user-choice/SKILL.md:7-11 | inside orchestrate model step (orchestrate/SKILL.md:36) | fold into orchestrate | 1000 |
| P-F2 | fold | skills/luna-bank-framework/adr-proposal-in-item-worktree/SKILL.md:7 | orchestrate step 2a sets up the worktree | one clause in 2a | 350 |
| P-F3 | fold | skills/luna-bank-framework/write-handoff-notes-by-next-step/SKILL.md:7-9 | moment is handoff step 2 | fold into handoff | 680 |
| P-F4 | fold | skills/luna-bank-framework/wayfinder-maps-in-repo-docs/SKILL.md:7-15 | framework `map` skill exists (not opened) | fold into map | 1800 |
| P-F5 | fold | skills/luna-bank-framework/session-research-fanout/SKILL.md:7-11 | moment inside session-analysis | fold into session-analysis | 920 |
| P-F6 | fold | skills/luna-bank-framework/curate-audit-read-apply-and-drafts/SKILL.md:7-8 | moment in curate reporting | fold into curate | 570 |
| P-F7 | fold | skills/luna-bank-framework/set-temp-memory-bank-in-test-tasks/SKILL.md:7 | moment is briefing; implementer-brief lacks it | fold into implementer-brief | 550 |

## Owner decisions

- G-D2 (2026-11-15): 1A (owner first said 1B, then changed to 1A). `rules/global/delegate-bulk-reading.md` owns the delegate threshold; cut the threshold clause from `~/.claude/CLAUDE.md` Context hygiene and keep its conversation-input line (do it yourself or `fork`, never a fresh agent). Not applied yet.

## Proposed batches

1. Uncontroversial bank edits (owner go-ahead needed): G-D1, G-X1..X3, G-P1, G-P3..P9, P-X1..X3, P-P1..P5, P-C3.
2. Owner choices: G-D2 (which owner), G-P2 (split present-decisions), all demotes (G-M*, P-M*).
3. Framework PRs, then remove bank copy: all folds (G-F*, P-F*).
4. Checks first, rule removal after: G-C*, P-C1, P-C2.

## Batch 3 status

| Row | Result |
|-|-|
| G-F1 | added `agent-skills/orchestration/delegate-to-subagent/SKILL.md:16` |
| G-F2 | added `agent-skills/orchestration/delegate-to-subagent/SKILL.md:20` |
| G-F3 | added `agent-skills/user-invoked/log/SKILL.md:10` |
| P-F1 | added `agent-skills/orchestration/orchestrate/SKILL.md:36` |
| P-F2 | added `agent-skills/orchestration/orchestrate/SKILL.md:69` |
| P-F3 | added `agent-skills/user-invoked/handoff/SKILL.md:14` |
| P-F4 | skipped: `map` writes `docs/map.md`, not the wayfinder flow; no framework skill owns wayfinder maps, so the bank copy stays until one does |
| P-F5 | added `agent-skills/utility/session-analysis/SKILL.md:54` |
| P-F6 | added `agent-skills/user-invoked/curate/SKILL.md:19` |
| P-F7 | added `agent-skills/orchestration/implementer-brief/SKILL.md:14` |
