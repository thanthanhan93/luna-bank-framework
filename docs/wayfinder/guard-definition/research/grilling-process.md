# Grilling process for the remaining guard map (user away, 2026-11-01)

Agreed with the user before they left.

## Goal

Settle the open topics of the map, so the user reviews one set of proposed answers on return and grills them against their needs.
The Guard definition (`../01-guard-conditions.md` Resolution) is settled and is the most important part of the component: every answer must fit it, and it is not reopened.

## Roles

- **Lead:** session `luna-bank-framework-6f` (main session). Writes each round's questions with a recommendation, decides, records.
- **Reviewer:** session `luna-bank-framework-e4`. Checks each answer against the user's needs (quoted below): does it serve them, is it the simplest thing that does.
- **Red-team:** session `luna-bank-framework-70`. Attacks each answer: how it breaks the management goal (unsafe removal, unreadable presentation, signal that cannot show effectiveness or bugs, an agent that cannot propose from the definition).
- **User:** final reviewer; nothing is final until the user approves.

## User's needs (translated from Vietnamese)

- The user decides to add a guard, based on the agent's observation or the agent's own analysis of sessions; once the agent holds the Guard definition, working together is easy.
- Guards must be managed: when the user asks, they are presented in a format that lets the user decide on removal; an interface retrieves a guard's information and removes it safely; user or agent may remove, without breaking other guards.
- Each guard leaves a signal, as evidence of effectiveness or of bugs.
- Destination (`../map.md`): an approved proposal defining Guard and its management; nothing is built.

## Topics, in order

1. Ticket 06 lifecycle (Round 1 settled in `../06-guard-lifecycle.md`).
2. Ticket 05 declaration and storage.
3. Ticket 04 moments and effects.
4. Ticket 02 reminder experiment (whether it gates the proposal).
5. Proposal shape and where the agent holds the definition.

Background questions and a first sonnet critique: `remaining-questions.md`.

## Round mechanics

1. The lead writes `grill-<topic>.md` in this folder with numbered questions, each with a recommendation and why, and messages both critics.
2. Each critic reads it and replies to `luna-bank-framework-6f` by SendMessage, per question: `Qn: agree | disagree | amend`, own answer, reason in at most 3 lines; then a `Missing:` list of big questions not asked.
3. The lead resolves: where both agree, the answer stands; where they disagree, the lead sends the specific disagreement back with a reasoned resolution and both argue again, until the answer is the best one found or the arguments repeat.
   Remaining dissent stays visible in the record, never averaged.
   Stop rule (user 2026-11-01 "grilling là grill tới khi ko còn ra câu hỏi gì nữa"): a topic is done only after a round in which both critics reply with no amend and no Missing on the written Resolution; a round that raises anything new is followed by another round.
4. The lead appends each round's verdicts to the topic file and writes `## Resolution (proposed, pending user)` in the ticket; tickets stay open.

## Limits

- Critics are read-only: no file edits, no git, no bank writes; they read the files named and the repo or bank as evidence.
- No edits to `protocol/`, the glossary or a proposal; no commit, push or merge.
- Facts are looked up, never decided by vote.
- Test for each change (bank rule anchor-refinements-to-the-goal): it fixes a factual error or contradiction, or serves a stated need; it does not import engine mechanics, limits or file names into the definition.

## Output for the user's return

`summary-for-user.md` in this folder: per topic, the proposed answers, the questions only the user can decide, and any remaining dissent.
