# Prompt layer boundaries: commands own role behavior, pstack files own step patches and mechanics

Date: 2026-12-06
Owner: than.an
Source: user 2026-12-06 "đồng ý 1B, 2A, 3B, 4A, 5A"; revised the same day: 2A to 2B ("bản Question nó chỉ dành cho Dispatcher nói chuyện với lại User thôi. Khi nào mà nó đủ General thì mình sẽ mang qua Protocol sau"), 3B to 3A ("mình sẽ so sánh giữa autopilot với dispatcher xem là mình thiếu ý gì để mình bỏ vào"), quota owner to the dispatcher ("nên có một nơi để thay đổi là ở đây sẽ là dispatcher")
Discussion plan: bank work doc `work/luna-bank-framework/docs/2026-12-06-prompt-layer-boundaries/2026-12-06-prompt-layer-boundaries-plan.md`

## Problem

Editing a command, skill or pstack extension shifts dispatcher, lead or brainstormer behavior off intent and takes several fix rounds.
The same behavior is stated in two or three files (`prompts/pstack/bank.md`, `prompts/pstack/orca.md`, `prompts/commands/{dispatcher,lead}/SKILL.md`, `prompts/protocol/`), so an edit to one leaves the others competing.
`docs/policies/prompt-standards.md` excludes `prompts/pstack/` from its scope; ADR 0046 Adapter row is the only owner of what those files hold.

## Choice

| # | Question | Chosen | Rejected |
| --- | --- | --- | --- |
| 1 | Scope | **1B:** clarify owners, then migrate every overlap | 1A owners only; 1C 1B plus a structure test |
| 2 | Owner-question policy | **2B (revised from 2A):** the dispatcher owns `DEFAULT:` versus `bank question ask`, as the one session that talks to the owner; a lead records `DEFAULT:` or `ask`s the dispatcher; the policy moves to protocol once a session outside the dispatch flow needs it | 2A protocol owns it (only the dispatcher and its leads reach the moment, `prompt-standards.md` Placement) |
| 3 | `autopilot-full` patches in `bank.md`/`orca.md` | **3A:** drop `autopilot-full` from `extends:` and delete its patches; the dispatcher replaces it; mechanisms worth keeping are added to `dispatcher/SKILL.md` after a comparison | 3B `/dispatcher` runs `poteto-mode` `autopilot-full` (two orchestrators, three bundled steps conflict with bank rules) |
| 4 | agy quota recovery | **Dispatcher only switches:** `orca account select` sets the account for the whole Orca host, shared by every lead; a lead that hits quota asks the dispatcher and restarts the unit after; with no dispatcher (user-invoked lead, brainstormer) the session asks the owner; switch commands and thresholds stay in `orca.md` as mechanics | 4A the session that started the worker switches (leads flip the shared account against each other); 4B each command holds its own steps |
| 5 | Where pstack files' holds/never-holds live | **5A (refined):** `docs/policies/pstack-integration-standards.md` holds the editing rules (command-role steps go to commands, orca mechanics name no role, a replaced playbook stays out of `extends:`); what each file holds is described in `docs/spec/orchestrate/README.md` Owners and ADR 0046, not restated in the policy | 5B rows in prompt-standards "File roles" |

## Work

1. `pstack-integration-standards.md`: editing rules (command-role behavior never lives in pstack files); `docs/spec/orchestrate/README.md` Owners describes what each file holds; cite ADR 0046, whose Adapter row "Never owns" cell adds command-role behavior.
2. Move dispatcher and lead behavior out of `bank.md`/`orca.md` into the commands (lead spawn spec, lead log before `worker_done`, dispatcher rejects a report without log path).
3. Merge rules with two owners: log before `worker_done`, merging `origin/main` (`lead/SKILL.md` versus `orca.md`), owner questions (2B), tab and worktree naming (`dispatch.md` Naming), effort syntax (`models.md`), `<key> <title>` format (`backlog.md`).
4. Remove `autopilot-full` from `extends:` in `bank.md` and `orca.md` and delete their `autopilot-full` patches; move any rule still needed into `dispatcher/SKILL.md` or protocol.
5. Compare bundled `autopilot-full` with `dispatcher/SKILL.md` and `lead/SKILL.md`; list mechanisms the dispatcher lacks (stuck-agent detection, hourly audit tick, two fix-forward ceiling, independent verify) and the owner picks which to add.
6. Quota: "who switches" moves to `dispatcher/SKILL.md`; `lead/SKILL.md` gets "on agy quota, `ask` the dispatcher, wait, restart the unit"; `brainstormer/SKILL.md` and a user-invoked lead ask the owner; `orca.md` keeps the switch steps with no role named.
7. Remove the repeated sentence in `dispatcher/SKILL.md` step 3.
8. Verify per `prompt-standards.md` "Testing prompt changes" and `pstack-integration-standards.md` "Verify behavior": Static, `node --test bin/prompt-refs.test.mjs`, A/B on changed command steps, `check-playbooks.mjs`, Live smoke of `/dispatcher` and `/lead` on the pinned pstack.

## Consequence of 3A

In a bank project the dispatcher is the only orchestrator. A request that routes `poteto-mode` to `autopilot-full` runs it with no bank patches (subagent owners, rebase, force-push), so bank projects run multi-item work through `/dispatcher`.

ADR 0046 is amended: its Adapter row now also excludes command-role behavior (5A).

ADR: not needed: easy to reverse (prompt and policy edits only, no data or code migration).
