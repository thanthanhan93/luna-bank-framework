# Rule, skill and knowledge definitions: tiered routing of session lessons

Date: 2026-10-29
Status: closed draft — settled 2026-10-29; revised 2026-10-30 twice after two critic reviews (1: sensors → occasions with actions; 2: negations of rejected ideas removed from definitions, clause 5 = not cheaply recoverable); FINAL FORM = ADR 0037 (accepted 2026-10-30, docs/adr/0037-layer-membership-definitions.md): rule clause 3 source-as-witness, clause 4 testable, knowledge clauses 1+2 merged into "External and stable" (4 clauses total), drift occasions = clauses on existing protocol lines. Where this doc differs from the ADR, the ADR wins.

## Context

Rules are always loaded into context, so every weak rule taxes every session. The current definition ("an evidence-backed lesson for later sessions", protocol + glossary) checks provenance only, never applicability. The 2026-10-29 Hoare-triple audit ({P} C {Q}) of all 36 rules found 4 failures, all on the trigger side (missing P or P narrower than Q), none on evidence — proving the blind spot is applicability, not provenance.

Principle: the capture layer stays dumb (log sections unchanged, cheap to write, lossless); classification belongs to /curate alone.

The knowledge test has the mirrored weakness, found by user inspection the same evening: it filters durability ("still true next month") but not usefulness, so state snapshots and counts ("As of 2026-10-18, 176 atomic notes…") pass as knowledge. The fix below defines knowledge by relative invariance and detectable drift instead of claimed permanence.

## Decision — Rule definition

A lesson becomes a rule iff all four hold:

1. **Self-hidden recurring trigger (P).** It names an observable situation that recurs, and nothing in that situation prompts a lookup.
2. **Determinate behaviour (C).** It changes what the agent does, not what the agent believes. "Be careful when…" is not a rule.
3. **Verifiable outcome with evidence (Q + source).** After following the rule, one can judge true/false whether it worked; `source:` shows real harm in its absence (user correction, bug, waste) or a user order. Rules guarding imagined risk without either have no slot.
4. **Not demotable.** If needed only at a known moment, it belongs in a skill (load-at-use). If findable when needed, it belongs in a knowledge note (found by search). A rule is the last resort, when both paths fail because the trigger itself must be resident.

This replaces "an evidence-backed lesson for later sessions" in `protocol/rules.md` and the glossary Rule entry.

Scope is part of the cost, decided after the four conditions. A project rule taxes every session in that project; a global rule taxes every session in every project, and the context budget silently drops overflow global rules (the "rules not loaded (budget)" warning). Route by the trigger's recurrence domain: recurs only inside one project's context (its repo, tools, workflows) → that project's scope; recurs in any project → global. Unsure → project scope; /curate promotes when evidence shows the trigger fired elsewhere. The four conditions themselves are scope-independent.

## Decision — Skill definition and destination

- A skill is content plus a trigger description, matched and loaded exactly when needed. It is the only load-on-demand mechanism.
- Moment-of-use lessons default to editing an existing skill.
- A new skill is created only when all hold: a recurring moment, no existing skill owns it, enough content for a meaningful trigger description, and user approval. /curate proposes; it never creates a skill on its own.
- Skills hold agent actions only (existing rule `skill-states-agent-actions`).

## Decision — Knowledge definition

Layer purpose: knowledge holds durable facts about the external world and the user that an agent cannot recover cheaply when it needs them: their tools, versions, projects, preferences, and the behaviour of systems they and others run. All three layers patch agent blind spots: rules patch situations the fleet would not recognise, knowledge patches facts the fleet cannot recover cheaply, skills patch procedures the fleet has not rehearsed.

A fact becomes a knowledge note iff all five hold:

1. **Slow decay.** Truth changes only by events outside our own activity, slowly enough to outlive the tasks that need it. Version pinning ("claude-mem v15.4…") declares the decay boundary explicitly. "External" is relative to the recording project: another team's or a vendor's changes (team B, Google, Anthropic) are external events; changes to our own code are not. Cheap check: still true next month.
2. **Independent of our state.** No claim whose truth is a function of our current date, branch, data volume or code. "As of \<date\>, N notes", "X tests passing", "the work sits on branch Y" are snapshots → logs.
3. **Re-checkable.** The note carries a `source:` any session can re-check when an occasion arises. A fact that can never be re-verified is an observation, not knowledge; it stays in the log.
4. **Atomic declarative fact.** One fact per note; an explaining fact lives in its own note, never inside an overview. It states what is true: a multi-step procedure is a skill; resident behaviour with a self-hidden trigger is a rule.
5. **Not cheaply recoverable.** Not found in the current repo with one search or one targeted blame. Pointers are exempt.

One-line form: independent of our own state (date, branch, volume, code); dependent only on the external world — at the timescale of work, with a source to re-check when it drifts.

### Where behaviour facts live

Home = colocated with the actor that can make the fact false; the occasions that catch drift follow from the home. Notes carry no sensor field.

| System | Home |
|---|---|
| Repo whose docs we own (map.md, ADR) | repo docs |
| Our repo, line-level quirk | code comment (highest colocation: editing the code touches the fact) |
| Our repo, user-declared docless | bank note, commit-pinned — a marked exception to clause 1, offset by a declared decay boundary + invalidation duty |
| Someone else's system (tools, other repos) | `knowledge/<B>/`, or global if not a bank project |
| User preferences and quotes | knowledge note (global or project scope) |

Tie-break for facts with two actors (our code combined with a vendor tool) or cross-owned projects: prefer the home this session can write to now — `knowledge/<B>/` with a source into B is the interim home; a session in B migrates the fact to B's repo docs when it edits that code.

State snapshots, counts and test-run outputs fail clauses 1-2; they are log material.

### Drift occasions

Examples, not exhaustive. Each occasion names an action; the action lives in the protocol at the moment it happens (load-at-use), never on the note.

1. **A task edits the owning code** → the repo docs change in the same PR; colocation does the work. Strongest.
2. **Reading release notes to upgrade a tool** → search notes for that tool and version; notes about the old version are suspects. Catches drift before re-explore.
3. **A tool behaves differently than expected** → search notes for the entity before writing a new one.
4. **Debugging, after root cause** → grep notes about the entities involved; a note proven wrong gets CORRECTS + invalidation.
5. **The user corrects or mentions** → the CORRECTS path the protocol already holds. Re-check to find truth, not to defend — user right → concede, fix, CORRECTS; note right → show evidence and hold (facts are not preferences); both right at different scopes (version) → update the boundary. The only occasion for preferences.

Backstop: the /curate staleness sweep — scope of the open backlog item `curate-layer3-staleness`, not yet in place. Every note needs it; invariance only lowers its frequency.

### Cost asymmetry (why no usefulness gate)

A rule taxes every session, hence four strict conditions. A knowledge note costs one INDEX line at rest, hence five cheap checks on the note itself — no usefulness or origin gate. Usefulness is the explanation of the layer, not a gate — it emerges from search demand.

## Routing map

| Source (capture) | Destinations (curate) | Sinks |
|---|---|---|
| `Facts:` invariant fact about an external system or the user | knowledge note in `knowledge/<B>/` or global (5 clauses) | stays in log |
| `Facts:` behaviour of a repo whose docs we own | repo docs / code comment, written by a session in that repo; /curate declines the bank note | stays in log |
| `Facts:` state snapshot, count, run output | none — the log is the home | stays in log |
| `Lessons:` (corrections, pushback) | rule (4 conditions) or skill instruction (moment-of-use) | stays in log, declined ledger |

- Curate may reclassify a mistyped lesson as a fact at read time (type correction, not a standard destination).
- `log.md` section structure unchanged.

## Consequences

- `protocol/rules.md`: replace the definition sentence (spec edit, after review).
- Glossary: Lesson entry becomes "A candidate for a rule, skill instruction or knowledge note; routed by /curate"; Rule entry updated to the 4 conditions.
- /curate routing gains the skill destination — scope of the open backlog item `curate-funnel-too-wide`.
- Cluster-merge pass: /curate groups existing rules by trigger-moment; a cluster of N+ rules with an owning skill merges into that skill; a thin pointer rule ("when X, load skill Y") remains only where the skill cannot auto-trigger. Serves `merge-or-invalidate-project-notes-to-shrink-index`.
- With the higher bar, fewer lessons become rules; more stay in logs or land in skills. /curate output shifts accordingly.
- `protocol/knowledge.md`: replace the knowledge test with the 5 clauses, the drift occasions and the behaviour-fact routing (spec edit, after review).
- The drift occasions become trigger+action lines in the protocol's Read/Change sections at their moments (load-at-use), not attributes of notes.
- Glossary: Knowledge note entry updated to the 5 clauses, alongside the Lesson and Rule entries.
- Existing notes: state snapshots and own-code-behaviour notes migrate to repo docs or invalidate — scope of `merge-or-invalidate-project-notes-to-shrink-index` and `curate-layer3-staleness`.
- User preferences stay knowledge: no repo holds them (clause 5), so search is the only way to find them; weakest drift occasions, highest accepted drift rate.

## Closed decisions

1. Replace "an evidence-backed lesson" entirely; evidence sits inside rule condition 3. (Default taken on user go, 2026-10-29.)
2. Cluster threshold N = 3; /curate does not get free judgement per cluster.
3. Binding: /curate proposes, user approves, before any new skill is created.
4. User preferences remain knowledge — highest accepted drift rate, weakest drift occasions.
5. Drift occasions are examples, not exhaustive; adding a sixth changes nothing.
6. Repo-owned behaviour facts default to repo docs or code comments; a bank note (commit-pinned) is a marked exception for user-declared docless repos. Cross-owned or two-actor facts: prefer the home this session can write to now.
7. Knowledge clauses state properties of the fact, never its origin or who knows it.
8. Rejected, not negated into definitions: the "models already know this" filter (a prediction about training; varies by model and year) and the task-tag / routing-table loading system (rebuilds what skills are; the table is itself always-loaded context).

## References

- Hoare-triple audit of 36 rules, 2026-10-29: 32 OK, 4 failed (2 fixed, 2 deleted on user order) — session log `work/luna-bank-framework/log/2026-10-29-2223-present-backlog-classified-rule.md`.
- Knowledge-definition discussion, same evening: relative invariance, half-life, drift sensors, ownership routing — same session log.
- Critic review (claude-opus-5-5) of the sensor design, 2026-10-30: two wordings made the sensor primary; the revision drops the Sensor column, renames sensors to occasions with actions, adds the tie-break and the docless test.
- Critic review 2 (claude-opus-5-5) of the definitions, 2026-10-30: negations of rejected ideas removed from the definitions; clause 5 replaced by not-cheaply-recoverable; rule clause 3 widened with user order. User decision same day: dated eval results pass the clauses mechanically; no clarification sentence in the definition.
