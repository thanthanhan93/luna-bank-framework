# Curate simplify: fewer judgments per agent, a dedup step, script does mechanics only

Status: accepted.
Date: 2026-10-26.
Backlog: `curate-simplify-reduce-labels-branches-per-curate-agent-extr`.
Supersedes: PR #130 (orchestrator builds rule frontmatter) and PR #132 (EDIT/PROMOTE drafts carry full body), both closed.

## Problem

Curate was split into agents to make runs deterministic; results got less consistent.
User, 2026-10-25: extractor fact/lesson definitions are unclear ("khó biết knowledge hay rules"); the extractor picks among labels plus special cases; the drafter picks ADD|EDIT|PROMOTE|DEMOTE|...; the writer picks among 5 statuses plus 2 implicit mechanisms.
Goal (user): keep the workflow shape, lighten the orchestrator, and make each subagent consistent.
Constraint (user, 2026-10-26): "script đang làm mọi thứ quá phức tạp" (the script must not grow into the judge).

Decision surface on origin/main:
- **Extractor** (`agent-skills/curate/agents/curate-extractor.md:28-52`): labels `fact|lesson|todo|drop`, 6+ drop reasons (`already-in-bank`, `in-repo`, `not-durable`, `duplicate-in-batch`, `infra-noise`, `covered-by-log`), 4 special cases, and a `match: existing|new` field found by `bank search`.
  Lesson rule (`:31`) conflicts with `protocol/protocol.md:10`: an unbacked lesson becomes `fact` or `drop`, and a user correction becomes `lesson` with no evidence check.
  Gate 1 (`knowledge/luna-bank-framework/curate-pilot-gate1-2026-10-25.md`): 11 misses, 6 `in-repo` drops and 4 `not-durable` or invented drop reasons.
- **Drafter** (`curate-drafter.md:55`): 7 kinds (NEW, EDIT, PROMOTE, DEMOTE, kept, framework, no-op), 11 JSON keys including a hand-written `diff`, `delta`, `total`.
  `bin/curate.mjs` validates none of `drafts.json`; PROMOTE paths are undefined; EDIT carries only a diff, so the orchestrator hand-applies it (PR #127, reverted in `d48cdb0`).
- **Writer** (`curate-writer.md:31-45`): statuses `new|updated|invalidated|dup|already-in-bank`, retarget as `dup` with `path: null` (`:36`), and a companion report for `invalidated` (`bin/curate.mjs:96-107`).
- **Orchestrator** (`agent-skills/curate/SKILL.md:43,50-72`): copies facts files and respawns writers on retarget, writes `rules/` files and frontmatter, and builds `decisions.json` by hand.

## Decision

Settled by grilling with the user, 2026-10-25/26.

### Principles
- An agent makes judgments; the script does mechanics only: assign ids, compare id sets, check that files exist, write and copy files, diff.
- Each agent makes at most one kind of judgment.
- Rule budget is not a curate concern; `bank check` reports it downstream (user: "bank check là hệ quả ko nên dính vào curate").
- Curate never writes `protocol/`.

### Pipeline
1. `bank curate prep` (unchanged).
2. Extractors, in parallel batches.
3. `bank curate validate`: checks extractor output, assigns claim ids, writes `dedup-in-fact.json`, `dedup-in-lesson.json`, `dedup-in-todo.json`.
4. Three dedup runs in parallel: one prompt `curate-dedup.md` with `kind=fact|lesson|todo`, current sonnet.
5. `bank curate verify --dedup`: id-set check for fact and lesson; on failure respawn that dedup once.
6. In parallel:
   - `bank curate todos`: id-set check for todo, then writes the backlog; on failure respawn the todo dedup once.
   - One writer (facts).
   - One drafter (lessons).
7. `bank curate verify`: checks writer and drafter output; on failure respawn before the user reviews anything.
8. `bank curate apply --show`; the user answers y/n/e per draft; `bank curate apply --yes <numbers>`.
9. `bank curate commit`: `curated:` markers, commit with outcome lines.

Writer and drafter chunk size (one agent, or chunks of N target files on large runs) is decided after the pilot.

### Claim ids
`validate` assigns `<log>:<line>:<k>` (`k` = k-th claim on that line).
Agents copy ids, never invent them.
Every later check compares id sets: an id missing from output is a lost claim, an id twice is a duplicate, an unknown id is invented.

### Extractor
Judgment: label, scope, claim text.
- **lesson**: "when X, do or avoid Y", about how a future session behaves.
  Test: it reads naturally rewritten as an imperative.
- **fact**: describes the world, still true next month: measurements, tool behaviour, decisions the user settled.
- A user correction "don't do X" is a lesson; "X is wrong, Y is right" about a thing is a fact.
- **todo**: an improvement, a proposal, a new idea, or a clear task that still needs definition.
  Lifecycle steps of an item (remove worktree, run tests, merge PR, close item, release claim) are `drop` with reason `not-durable`, whether the item is open or closed.
- **drop**: reasons `in-repo` or `not-durable` only.
- No evidence filter (the drafter judges evidence), no target, no `match`, no `bank search`.
- `scope`: `<project>`, another project, or `global`; the dedup may change it.

```json
{"2026-10-25-1120-arch.md": [
  {"line": 14, "claim": "writer haiku 10/10, 40% cheaper than sonnet", "label": "fact", "scope": "luna-bank-framework", "reason": "pilot measurement"},
  {"line": 18, "claim": "fetch before creating a worktree", "label": "lesson", "scope": "global", "reason": "user correction"},
  {"line": 22, "claim": "rerun curate on 3 units", "label": "todo", "scope": "luna-bank-framework", "reason": "Open:"},
  {"line": 25, "claim": "PR 127 opened", "label": "drop", "reason": "in-repo"}
]}
```

### Dedup (one prompt, three runs)
Judgment: group claims that say the same thing (across batches), assign each group a target, existing or new.
It catches near-duplicate slugs (`discussion-topic` vs `discussing-topic`) that a file-exists check cannot.

| kind | reference list | target | next |
|---|---|---|---|
| fact | INDEX rows (path, summary) of touched scopes | `<scope>/<slug>` | writer |
| lesson | rules list (path, `summary:`) | `rules/<scope>/<slug>.md`; `from` to move a rule | drafter |
| todo | open items (id, title), closed items from `backlog/done/` | open id, or `new` with `title`, or `drop` for a closed item | `bank curate todos` |

Input: `[{id, scope, claim}]`, todo items also carry `tag` from a `(backlog <id>)` line ending.
Output:
```json
[{"target": "luna-bank-framework/curate-writer-pilot-haiku-vs-sonnet-2026-10-25",
  "claims": ["2026-10-25-1120-arch.md:14:1", "2026-10-25-1500-pilot.md:9:1"]},
 {"target": "global/new-slug", "claims": ["..."], "scope_changed": "luna-bank-framework -> global"}]
```
Script check: id set out equals id set in, each id once; scope is `global` or an existing project.

### Writer
Judgment: note content and status.
- Input: fact dedup output plus claim text and log line per id, and `exists` per target.
- CORRECTS lines edit the note in place (`updated`); git keeps the old text.
- Output per target: `{target, status: new|updated|dup, summary}`; the script derives path and `src` from the target and claims.

### Drafter
Judgment: rule body, or skip.
- Input: lesson dedup output plus claims; it reads the source log lines for evidence.
- Writes the full rule body to staging `<run>/rules/<scope>/<slug>.md`, never to `rules/`.
- Output per target: `{target, summary, quote}` or `{target, skip: "no-evidence" | "user-ordered"}`.
  `user-ordered`: the rule was written in session on the user's order (a `(bank: rules/...)` log line); a user order is evidence, no re-check.
- The script derives the kind: target absent in the bank = NEW, present = EDIT, `from` set = move.

### `bank curate apply`
- `--show`: per draft, number, kind, quote, and `git diff --no-index <bank copy> <staged copy>`.
- y = write, n = drop, e = the user says what to change; the orchestrator edits the staged file and reruns `--show`.
- `--yes 1,3`: copies approved files into `rules/`, adds frontmatter (`source`, `created`, `summary`), deletes `from`, records outcomes for `commit`.
- The orchestrator re-renders `--show` output in the old approval template: heading, `+<delta> lines`, What happened, Source, diff, y/n/e line.
- The script stays mechanical.
- Replaces the orchestrator's hand-written rule files and `decisions.json`.

### `bank curate todos`
Reuses `bin/curate.mjs:219-229` (moved out of `verify`), driven by `dedup-todo.json`:
- open item: append `- [ ] <claim> (src: <log>)` with `appendTodo` (`:110`, skips an existing line);
- `new`: `backlog add <title>` (a closed-item follow-up records `(follow-up of <closed id>)`), then append;
- closed item: `drop` only, outcome `todo-closed`; an append to a closed item is rejected.
Runs right after the todo dedup: user approval covers rules only, so nothing waits on it.
A cancelled run keeps written todos, no rollback; the next `/curate` or `bank sync` commits them.

### `bank curate verify` (after writer and drafter)
- Writer: status in `new|updated|dup`; false receipt is an error (`new`/`updated` with the file unchanged, `dup` with the file changed, `bin/curate.mjs:234-240`); every fact id appears in a report (an error, today a warn at `:242-243`); log hashes unchanged (`unitProblems`).
- Drafter: id set matches; every non-skip entry has its staged file; skip reason in the enum.

## Removed
- Extractor: `match`, `bank search`, the evidence check, drop reasons `already-in-bank`, `duplicate-in-batch`, `covered-by-log`, `infra-noise`, the special-case section.
- Drafter: kinds as output (PROMOTE, DEMOTE, kept, framework, no-op); `diff`, `delta`, `total`; DEMOTE entirely; `framework` entirely.
- Writer: `invalidated` and the companion note, `already-in-bank` (merged into `dup`), retarget and its respawn.
- Script and orchestrator: `companionProblems` (`bin/curate.mjs:96-107`), the retarget check, hand-written rule files, `decisions.json`.

## Rejected
- Writer status derived by the script from a hash snapshot: script too heavy; the writer reports status, `verify` catches false receipts.
- Retarget replaced by `skipped` claims: loses facts until a later run.
- Agents self-check instead of orchestrator `validate`/`verify` (user kept the orchestrator checks).
- Todo write at `commit`: nothing to wait for; written right after the todo dedup.

## Open (after the pilot)
- Gate before merge; candidate: Gate 1 ground truth (76 points), writer pilot (5 cases x 2), smoke `/curate` on 3 units in a sandbox bank copy.
- Writer and drafter chunk size.

## Implementation
Sequential, all tasks touch `bin/curate.mjs`; one fresh sonnet agent per task, tests in `bin/curate.test.mjs`.
1. `validate`: claim ids, new extractor schema, three dedup inputs; `curate-extractor.md`.
2. `curate-dedup.md`; `verify --dedup`; `bank curate todos`.
3. Writer: `verify` report phase; `curate-writer.md`.
4. Drafter staging and `bank curate apply`; `curate-drafter.md`; `commit` reads apply outcomes instead of `decisions.json`.
5. Docs only: `agent-skills/curate/SKILL.md`, `docs/spec/memory/curator.md`, `docs/map.md`.
Then one critic over `origin/main...HEAD` and a PR.
