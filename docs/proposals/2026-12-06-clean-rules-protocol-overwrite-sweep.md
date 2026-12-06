# Clean-rules sweep: bank rules/skills vs protocol + pstack/lead/dispatch/brainstormer

Swept all 41 rule files and 84 skill files in `~/bank`, compared against `prompts/protocol/protocol.md`, `prompts/protocol/dispatch.md`, `prompts/pstack/orca.md`, `prompts/pstack/models.md`, `prompts/commands/lead/SKILL.md`, `prompts/commands/dispatcher/SKILL.md`, `prompts/commands/brainstormer/SKILL.md`, and repo `CLAUDE.md`.
Priority per user order: rules/skills that overwrite protocol rules-of-play or change pstack/lead/dispatch/brainstormer behavior get deleted first; content worth keeping moves into the framework file by PR before the bank copy is removed.

## A. Conflict — bank side orders the opposite of a framework surface

| # | Finding | Evidence | Recommendation |
| --- | --- | --- | --- |
| A1 | conflict | `rules/global/present-decisions.md:17` "give no options and spawn no reviewers or thinkers" vs `prompts/commands/dispatcher/SKILL.md` step 9: every owner question goes through `bank question ask` with >=2 options and `--rec` required. In a dispatcher session the rule forbids what the dispatcher requires. | Fix the rule: scope the no-options clause to non-dispatcher sessions, or delete the clause. Owner: dispatcher SKILL step 9. |
| A2 | conflict | `rules/global/open-with-current-state.md` "the id only when asked" vs dispatcher SKILL steps 6 and 8: "naming each item as `<key> <title>`" always. | Fix the rule: exempt dispatcher reporting (the flow names the key to let the user answer questions), or delete the rule. |
| A3 | conflict | `skills/global/editing-agent-files/SKILL.md` "Reason in tiers S/M/L only: the concrete model per tier ... never named in the document" vs `prompts/pstack/models.md` (owner of concrete model names per role; `prompts/protocol/dispatch.md` routes by it). A session following the bank bullet refuses to write model ids the framework requires. | Fix the bullet: scope it to bank documents, never framework prompt files. Owner: `prompts/pstack/models.md`. |

## B. Fold into the framework, then delete the bank copy (promote / fold)

| # | Finding | Evidence | Recommendation |
| --- | --- | --- | --- |
| B1 | promote | `skills/global/place-agent-instructions/SKILL.md` bullets duplicate `docs/policies/prompt-standards.md:26,30`: "instruction needed at one moment goes in the prompt the reader loads then" is verbatim prompt-standards:30; "restate no protocol rule" and "a contract that binds every dispatcher goes in `prompts/protocol/`, pstack cites it never the reverse" restate prompt-standards:26 and the File roles table. | PR: add any bullet prompt-standards lacks ("delete a `CLAUDE.md` line that restates a skill trigger description"), then delete the bank skill. |
| B2 | fold | `skills/global/start-orca-workers/SKILL.md` — its moment (`orca orchestration worker-start`) sits inside `prompts/pstack/orca.md` "Run and worker starts" and dispatcher step 4. Its 2 bullets (pass `--spec-file`; run from a dir at/below one holding `prompts/agents/`) are mechanics orca.md lacks. | PR: fold the 2 bullets into `prompts/pstack/orca.md`, delete the bank skill. |
| B3 | fold | `skills/luna-bank-framework/return-weak-lead-work/SKILL.md` — one line; moment sits inside dispatcher step 5 (settle `worker_done`). | PR: add one sentence to dispatcher step 5 ("send weak task work back to the lead; never edit task code yourself"), delete the bank skill. |
| B4 | fold | `skills/luna-bank-framework/shape-starter-prompts/SKILL.md` — moment sits in dispatcher steps 3-4 (taking tasks, one lead per item, preset, waits-on). | PR: fold the 2 bullets into dispatcher steps 3-4, delete the bank skill. |
| B5 | fold | `rules/luna-bank-framework/dispatch-worktrees-in-worktrees-dir.md` — consistent with `prompts/pstack/orca.md` Worktree, but adds the `--worktree new-top-level` ban that orca.md lacks. | PR: add one clause to orca.md Worktree ("never `--worktree new-top-level`: it checks out at the repo root and leaves an empty shell"), delete the rule. |
| B6 | promote | `rules/luna-bank-framework/get-merge-approval.md` — duplicates repo `CLAUDE.md:11` "Never merge a PR without owner approval"; its only addition is "an approval covers that PR only". | PR: add the per-PR sentence to repo `CLAUDE.md`, delete the rule. |
| B7 | promote (owner decision) | `rules/global/humanize-replies-to-user.md` — layers the `humanizer` skill over every reply, but repo `CLAUDE.md` Response style states it owns user-facing reply style in every session. Two owners for one topic. | User choice: fold one line into `CLAUDE.md` Response style and delete the rule, or keep-global as a user order (source 2026-11-24). |

## C. Compress

| # | Finding | Evidence | Recommendation |
| --- | --- | --- | --- |
| C1 | compress | `rules/global/settled-artifact-deltas-get-owned-items.md` bullet 1 restates the inventory/map procedure the same bullet defers to `skills/global/backlog-item-handling` (Adding); the skill already holds it. | Compress the rule to the pointer plus its unique bullets (fidelity gates vs newest chốt; data-verify gate limits). |

## D. Checked, no finding

- No bank rule or skill contradicts `prompts/commands/brainstormer/SKILL.md` (never implements, items only on user ask, no `backlog status`) or `prompts/commands/lead/SKILL.md` (never merges); `backlog-item-handling` Adding bullets agree with brainstormer steps 3-4.
- `rules/global/ready-to-merge-claim.md` explicitly supports pstack `Shipping`; consistent, keep.
- `rules/luna-bank-framework/verify-before-user-decision.md` and `check-source-of-operating-limit` are meta-rules about the protocol, not overwrites; keep.
- `batch-subagent-results-into-one-reply.md` cites `worker.md` correctly (`prompts/pstack/orca.md:16` resolves it); keep.

## E. Description fixes (secondary, `bank audit skill-idle` status `missed`)

`git-workflow-hygiene` (117 misses, 50 loads), `check-readers-after-merge` (81/25), `reverify-pr-head` (47/3), `backlog-item-handling` (37/56), `pass-bodies-via-file` (17/8), `check-ci-node-version` (6/0). Rewrite `description` per `prompts/protocol/rule-skill.md` Description section in a follow-up batch.

## Order of application

1. A1-A3 (conflicts, per user priority: the bank side that overwrites the framework loses).
2. B1-B6 (folds, one PR per framework file touched; run the prompt-standards minimum methods per change).
3. B7 and C1 on owner decision.
