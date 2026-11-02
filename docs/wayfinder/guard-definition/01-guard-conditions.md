---
label: wayfinder:grilling
status: closed
priority: 1
assignee: user + main session
blocked-by: []
---
# Guard conditions

## Question

What are the conditions under which a hook is a guard, stated as positive, checkable properties of agent behaviour and harness moments (iff, all hold), with no dependence on where the instruction is stored?
Each condition gets a boundary scenario that it admits and one it rejects.
Includes: does a path match count as observable, given `docs/proposals/2026-10-25-drop-paths-rules.md` ("tương lai ko add paths nữa")?
Includes: the boundary against rule, skill and framework hook.

## Resolution

Grilled with the user 2026-11-01 (define-concept), two critic rounds (sonnet reviewer, opus red-team) and a comparison with Syzon's hook rules; working file `research/01-definition-candidate.md`.

Reopened 2026-11-01 by the user after the Syzon comparison: condition 3 widened so a check that itself produces the expected outcome (Syzon `SnapshotBeforeWrite`) is a guard (user 2026-11-01 "với tôi guard là 1 entity để giúp 1 instruction hay 1 observation hay 1 contract đc thực hiện thay vì đợi LLM nhớ mà làm và dễ bị drift"; "chốt lại định nghĩa mới tôt hơn cũ").
Previous condition 3: "On firing, the behaviour reaches the agent or its user before the agent's next step."
The user approved condition 3 as "acts before harm ... before the guarded action takes effect"; reworded in grilling (`research/grill-01-reopen.md`) to "before the agent's next step" (harm is not checkable; the old anchor still separates pre-commit from CI and admits a fix after the edit) and "the outcome of that behaviour" (ties the effect to condition 1, so records read later stay out); confirmed by the user 2026-11-01 ("1 .đồng ý").

> **Guard.** A check that keeps one expected behaviour holding without relying on the agent to recall it. A guard iff all hold:
> 1. **One behaviour.** It serves one behaviour the agent is expected to do or avoid; its message may list the steps that serve it.
> 2. **Reads the fact the behaviour is about.** It runs as a side effect of an event of the agent's work, and fires only when a fact of that event or of the agent's state, one the behaviour is about, shows the behaviour may apply.
> 3. **Acts before the next step.** On firing, before the agent's next step, its effect either reaches the agent or its user, or itself produces the outcome of that behaviour.
>
> Avoid: script, trigger, enforcement hook, hard/soft.

Purpose: a guard makes an instruction, an observation or a contract hold instead of waiting for the agent to recall it and drift; it serves misses that recur after the agent was told. It lets an agent propose, and the user approve, such a check, and lets anyone classify an existing hook.
Hook is the mechanism behind a guard, not the concept.

Settled:
- The definition states what, never how: effects (block, ask, inject, continue, warn, announced rewrite, silent rewrite, snapshot, fix after the action) and mechanisms (hook, permission rule, pre-commit hook, harness built-in) are an open list.
- The source of the behaviour (rule, skill, bug, protocol, CLAUDE.md) is not a condition; a recurring bug can be a guard's parent.
- A path in an event payload is a valid fact; `docs/proposals/2026-10-25-drop-paths-rules.md` covers only rule `paths:` frontmatter.
- One hook command can hold several guards (`git-guard` holds 3).
- Verdict is per occurrence: a pre-commit hook fired by the agent's commit is a guard; the same hook on the user's own commit is not.
- Guards are tagged by owner for lifecycle: `framework` (shipped with the bank code), `harness` (CLI built-ins), none (bank-managed); tags are not conditions.
- At a terminal event (session end) there is no next step in the session: the next step is the next session's first step.
- Silent effects (silent rewrite, snapshot, fix after the action) are guards since the reopen; the agent never learns of the miss, so every fire records its effect result (ticket 05).
- Effect names: "snapshot" is the effect; Syzon's role name for it is "recover".
- Canonical words: "check" (not script), "event" (not trigger, which the glossary uses for Skill's model-matched `description`); "infra hook" names a hook that operates the system and carries no behaviour.

Neighbours (not guards):
- **Rule / skill:** text the agent must recall or invoke (fails 2). A hook that injects a fixed rule on every prompt or session start reads no fact: it is a rule delivered by another channel (fails 2); whether re-injection reduces misses is a rule-loading question.
- **Tool the agent invokes:** `bank check`, linter, test suite run by the agent (fails 2).
- **Infra hook (plumbing):** `context`, `sync`, `skills-sync`, notification sounds, Syzon `stop-chain.ps1` and `Hook_StopReport` (fails 1: no behaviour the agent is expected to do or avoid). The same task run on a fact is a guard only when the agent is expected to do that task (the protocol does not ask the agent to sync: "`bank sync` pushes", so a conditional sync still fails 1); run unconditionally it fails 2.
- **rtk:** rewrites commands silently on a command fact, but no instruction, bug or user order asks the agent for that rewrite (`~/.claude/RTK.md`: "run commands normally"); nothing the agent is expected to do (fails 1); a silent formatter enforces a formatting instruction the agent was given (in).
- **Signal (observability):** a record of what happened, read later. Generic telemetry (Syzon `Hook_SubagentLifecycle`, `Hook_Telemetry`) serves no behaviour the agent owes (fails 1); a violation dashboard counts misses of a behaviour the agent does owe, but the record is read later and is not that behaviour's outcome (fails 3). A hook that writes the very record the agent was told to write, when the agent did not, is a fix after the action (in).
- **`log-stub`:** fires on the fact "session wrote no log", or on tool-error signals (`bin/feature/log-stub.mjs:29-30`, gate `:159`), and writes what /curate needs to triage, not the log the protocol asks the session to write: it serves /curate, as rtk serves token cost (fails 1, as before the reopen); confirmed by the user 2026-11-01 ("2. đồng ý").
- **Action result:** a tool's own validation error ("old_string not unique") is the action's output, not a check on a side event (fails 2).
- **Out-of-band check:** CI after push (fails 3).

Boundary scenarios (user verdicts):

| Scenario | Verdict | Deciding fact or condition |
|---|---|---|
| `git-guard` deny in the main checkout / on a merged-PR branch / worktree with no claim reminder | In | branch, PR state, claim file |
| `turnNudge()` after 10 turns with no log | In | no new log (check may misfire: "may apply") |
| Context-size warning naming log, /handoff, /clear | In | token count |
| Bare `settings.json` deny with no reason | In | tool name |
| Ask on `Bash(rm -rf)`; harness default approval prompt (`harness`) | In | command; reaches the user |
| Pre-commit lint in the agent's `git commit` | In | staged files |
| Stop hook blocks a reply lacking Vietnamese diacritics (ư ê ă ơ đ) and makes the agent rewrite | In | reply characters |
| Stop hook keeps the agent going until a goal is met | In | goal state |
| Stop hook, model-judged, "tests ran before claiming done" | In | transcript |
| Block Write/Edit containing an API-key-like string | In | file content |
| Block Edit under `dist/` or generated files, pointing to the source | In | path |
| Block `npm install` in a pnpm repo, suggest `pnpm` | In | command |
| Harness blocks Bash `sleep`, Edit before Read (`harness`) | In | command, transcript |
| Formatter that reports "formatted, do not format by hand" | In | announced |
| Syzon `Hook_ProtectFiles`, `Hook_PromptKeywords`, `Hook_ReadCountNudge`, `check-git-uncommitted` (relayed) | In | path+command, prompt keyword, read count, repo state |
| Syzon `SnapshotBeforeWrite`; silent formatter on the file the agent edited, enforcing a formatting instruction the agent was given (since the reopen; Out before) | In | protected path in the command; edited path |
| `context` loads rules and INDEX | Out | 1 (infra) |
| Fixed "use pnpm" / "never work on main" injected every prompt | Out | 2 (rule by another channel) |
| "always use pnpm" in CLAUDE.md; rule text; skill | Out | 2 |
| `bank check`, linter, tests run by the agent | Out | 2 |
| Pre-commit on the user's own commit | Out | 2 |
| Tool validation error | Out | 2 |
| CI after push | Out | 3 |
| Telemetry, Syzon `Hook_SubagentLifecycle`, `Hook_Telemetry` | Out | 1 (observability: no behaviour the agent owes; was 3 before the reopen) |
| Violation dashboard (counts misses of an owed behaviour) | Out | 3 (read later, not the behaviour's outcome) |
| `log-stub` stub when the session wrote no log | Out | 1 (serves /curate) |
| `sync`, `skills-sync`, `afplay` on Stop, Orca hook, rtk, Syzon `check-log-drops`, `stop-chain.ps1`, `Hook_StopReport` | Out | 1 |
| Permission allow rule | Out | 1, 3 |

Rejected:
- **Hard/soft (enforced vs recalled) as the defining split:** a reminder the agent may ignore still steers it; "enforced" misclassified every inject case (critic round 1); the user dropped it.
- **"No model judgment" as a condition:** gates on implementation (prompt hook vs command hook); determinism, token cost and testability go to admission (ticket 06).
- **"With its reason" as a condition:** would exclude a bare permission deny; the reason in the message is a quality criterion (ticket 06).
- **"Breaks the behaviour":** fits only "avoid" behaviours; nudges mark when a behaviour applies.
- **"Exactly one behaviour" counted literally:** messages list several steps of one obligation.
- **"Passes silently on other occurrences":** vacuous once a matcher narrows the event; replaced by reading the fact the behaviour is about.
- **Repeated failure as a condition:** origin, not nature; it is an admission criterion (ticket 06).
- **Parent must be a rule or learned skill / instruction in context:** depends on other entities; bugs qualify.
- **"Same session":** replaced by "before the agent's next step", which separates pre-commit from CI.
- **"Reaches the agent or user" as the only effect path (condition 3 before the reopen):** gated on the channel, not on the behaviour holding; it excluded recover, which serves a recurring miss.
- **"Any hook that helps an instruction be done":** admits rule loading and unconditional sync; the fact condition (2) keeps them out.
