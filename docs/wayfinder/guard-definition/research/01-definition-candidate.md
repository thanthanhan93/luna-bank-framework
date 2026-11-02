# Guard definition: candidate (ticket 01)

Superseded: the approved definition is in `../01-guard-conditions.md` Resolution (revision 3). This file keeps revision 2, the input to the second critic round.

## Purpose

Guard lets an agent propose, and the user approve, a check that runs at the moment a behaviour applies and puts that behaviour before the agent, so the system does the right thing more often and unexpected behaviour is reduced; it also lets anyone classify an existing hook as guard or not.
User's words (translated): "a guard is just a mechanism that helps the system act more correctly; even an inject or a warning is a buffer step that helps the agent limit unexpected behaviour."
Who applies it: agents (a session, /curate on repeated failure) and the user; an agent must classify an unseen case from the definition alone.

## Candidate definition

> **Guard.** A check the system runs on an event of the agent's work that, at the moment one behaviour applies, puts that behaviour before the agent or its user to steer the next step. A guard iff all hold:
> 1. **One behaviour.** It serves one behaviour the agent must do or must not do; its message may list the steps that serve it.
> 2. **Selective machine check, fired by the system.** It runs on an event of the agent's work without the agent invoking it. A machine check, with no model judgment, selects the occurrences where the behaviour applies; on the others it passes silently.
> 3. **Reaches before the next step.** On firing, the behaviour reaches the agent or its user before the agent's next step.
>
> Avoid: script, trigger, enforcement hook, hard/soft.

## Settled with the user

- The definition states what a guard is, never how: no list of effects (block, ask, inject, continue, warn are implementations, open list), no named mechanism (hook, permission rule, pre-commit hook all count), no storage location.
- The hard/soft (enforced vs recalled) framing is dropped; a reminder the agent may ignore is still a guard.
- The source of the behaviour (rule, skill, bug, protocol) is not a condition; a recurring bug can be a guard's parent.
- "Created only after repeated failure while the instruction was in the prompt" is an admission criterion for lifecycle, not a definition condition.
- A path in a tool-call payload is valid check input; `docs/proposals/2026-10-25-drop-paths-rules.md` covers only rule `paths:` frontmatter.
- Framework-installed checks that steer a behaviour (`git-guard` denies, `turnNudge()`) are guards, tagged `framework` for lifecycle; hooks that only operate the bank (`context`, `log-stub`, `sync`, `skills-sync`) are not.
- Guard tells the agent what to do or not do (prescriptive); a signal only tells what happened (descriptive).
- Silent input rewrite (rtk hook) is a transform, not a guard.
- Canonical words: "check" (not script), "event" (not trigger, which the glossary uses for Skill's model-matched `description`).

## Open (not yet decided by the user)

- Keep "no model judgment" now that "hard" is gone? (candidate reasons: testable, predictable, no token cost per event, an agent can propose it from observed facts)
- A reason in the message: definition condition or quality criterion? (a bare `settings.json` deny carries none)
- `ask` (reaches the user, not the agent) as a guard.
- Pre-commit hook inside the agent's action In; user's own commit and CI Out.
- Harness built-in blocks (Bash `sleep` block, "file not read" on Edit) as guards owned by the harness.

## Cases

| Case | Source | Verdict (user) |
|---|---|---|
| `git-guard` deny checkout on main | `bin/feature/git-guard.mjs:35` | In |
| `git-guard` deny on merged PR branch | `bin/feature/git-guard.mjs:45` | In |
| `git-guard` reminder: worktree with no claimed backlog item (inject) | `bin/feature/git-guard.mjs:61` | In |
| `turnNudge()` write-log nudge every 10 turns (inject) | `bin/feature/context-guard.mjs:24` | In |
| Context-size warning naming log, /handoff, /clear | `bin/feature/context-guard.mjs:35-39` | In |
| Permission deny in settings.json; git pre-commit hook | - | In |
| `context` loads rules/INDEX at session start | `bin/feature/context.mjs` | Out |
| `log-stub` writes `signals:` | `bin/feature/log-stub.mjs` | Out |
| `sync`, `skills-sync` | - | Out |
| rtk hook rewrites commands silently | `~/.config/opencode/plugins/rtk.ts` | Out |
| Rule text, skill | glossary | Out |
| `bank check`, linter, tests the agent runs itself | - | Out (proposed) |

## Neighbours

| Concept | Current definition | Owner |
|---|---|---|
| Rule | "A resident lesson: passes the four conditions in the protocol's Rules section" | `protocol/glossary.md` |
| Skill | "Content plus a trigger `description` naming the moment it applies" | `protocol/glossary.md` |
| Hook | harness term: on an event, run a command; one mechanism among several | harness |
| Framework hook | hook that operates the bank | map Notes |
| Signal | record of what happened (`log-stub` `signals:`) | glossary Stub |
| Transform | input rewrite not reported to the agent | none yet |
| Tool the agent invokes | `bank check`, linter, test suite | none |
| Model-judged hook | Claude Code prompt/agent hook type | harness |

Background: `docs/reports/2026-11-01-guard-definition-findings.md` (its "Definition draft" is superseded by this file), bank `knowledge/global/harness-hook-events.md`.
