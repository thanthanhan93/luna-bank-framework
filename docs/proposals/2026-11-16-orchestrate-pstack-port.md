# Port pstack's flexibility, verification, interaction and principles into orchestrate

Status: ordered by the owner 2026-11-16 ("tôi muốn có 1 pr theo hướng port qua orchestrate toàn bộ ý đáng giá sự linh hoạt"; scope: "Linh hoạt, điểm verification mạnh, cách tương tác vs user, 24 principal"; "pr mới cho cách mới ko đụng 530").
Item: `orchestrate-pstack-port`.
Relation to PR 530: independent; 530 bridges pstack to the bank, this PR makes orchestrate stand alone with pstack's worth-keeping ideas, so the owner can try both and keep one.

## Problem

`orchestrate` runs one loop for every kind of change (`SKILL.md:38-51`): no repro-first step for a bug, no behaviour pin for a refactor, no way for a repo to change a step without editing the skill.
Verification has red-first and the patch-id re-review (`SKILL.md:141,166`) but no rule that a change runs on its real surface, and the reviewer has no verdict for "could not check".
A question the run could answer by running something still goes to the user.
pstack (0.9.138, MIT) has each of these; its 24 principles have no index here.

## Choice

`orchestrate` stays the single owner; pstack's ideas go into it, not beside it.
- **Playbooks** in `references/playbooks/`: feature, bug-fix, refactoring, session-pickup, prototype; each lists only the steps it adds at named loop steps. `SKILL.md` `## Playbooks` picks the first whose `when:` holds.
- **Overrides**: `.agents/orchestrate/*.md` in the user's home or the repo changes a quoted line of the loop or a playbook (`**After|Before|Replace|In** "<quote>"`, pstack's grammar). `scripts/check-overrides.mjs` (Node, no deps) names a stale anchor; `tools/orchestrate-overrides.test.mjs` tests it.
- **Verification bar**: verified / not verified / inconclusive in step 4; a run on the surface a user reaches before done; reviewer verdict `INCONCLUSIVE` and a closed review gate when no independent review ran.
- **Interaction**: observe-instead-of-ask via the prototype playbook; candor ("no" is a valid answer); principle citation in the PR body.
- **Principles**: `references/principles.md`, the 24 as one on-demand index (trigger, do, owner in this repo, what checks it).

## Options weighed

Two thinkers (opus, sonnet), briefed with the owner's goal, decided each area independently.

| Area | Agreed | Disagreed, and the pick |
|-|-|-|
| Flexibility | playbooks inside orchestrate, override grammar plus a Node drift checker, no second router | count: sonnet 9 types, opus 6; picked the 5 both named minus investigation (the auto Idea phase owns answers) |
| Verification | three-valued verdict, closed review gate, prove on the real artifact; red-first and patch-id already present | shipping verifier: opus rejects (D1 asks per merge), sonnet ports it; not ported |
| Interaction | observe-instead-of-ask, candor; drop never-block-on-the-human and pstack's reply style (user rules win) | none |
| Principles | one on-demand index, owners cited not restated | location: sonnet `references/`, opus `docs/`; picked `references/` so the skill loads it |
| Shape | - | opus a 3-PR stack, sonnet one PR; picked one PR (the owner's order) |

## Rejected

- pstack's router and all 23 playbooks: autopilot, hillclimb, babysit, visual-parity and the forensics playbooks have no situation here (`docs/proposals/2026-11-08-pstack-gap-import.md:64-65`).
- Never block on the human as written: conflicts with the owner's `hold-until-go-ahead`; only its read-only part (run a check instead of asking) is kept.
- 24 principle skill files: a second owner beside `rules/` and a skill listing each.
- pstack's per-PR shipping verifier: D1 already asks the owner before each merge (`references/decisions.md:13`).
- pstack's model sheet: `pick-model` owns bands.

## Verification

- Unit: `tools/orchestrate-overrides.test.mjs` (pass, stale anchor, unknown stem, missing `when:`, unquoted change, router names every playbook file).
- Headless smoke on a sandbox bank (one planted bug, one repo override): results in the PR body.
- The `agents/reviewer.md` verdict reaches Claude Code only after `bank setup` re-runs post-merge.

## Reversal

Revert the PR: orchestrate runs one loop again; no data or format depends on it.
If a blind eval later shows the typed playbooks catch nothing the loop misses (kill trial `2026-11-08-pstack-gap-import.md:251`), delete `references/playbooks/` and the `## Playbooks` pick line.
