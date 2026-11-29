# pstack: playbooks, skills, principles, and agents

**pstack** is a workflow plugin (pinned at `0.9.155` in `prompts/pstack/version`) that guides agents from request intake through verified PR delivery.
This page explains what pstack contains, how it triggers, how its parts connect, which command fits each situation, and how this repo wires pstack to Orca.
Authoritative definitions live in the plugin directory `~/.claude/plugins/cache/pstack-claude/pstack/0.9.155/` and the repo extensions under `prompts/pstack/`.

## 1. What pstack is and its three component types

pstack splits workflows into three component types (counted on `0.9.155`: **22** playbooks, **68** skills made of **44** active skills and **24** passive principles, plus **4** agents).

```mermaid
flowchart TD
    Hook["SessionStart hook"] --> Mode["poteto-mode"]
    Mode --> Playbook["22 Playbooks<br/>step lists per task type"]
    Playbook --> Active["44 Active Skills<br/>model-picked or /name"]
    Playbook --> Principle["24 Principles<br/>passive rules applied on match"]
    Active --> Agent["4 Specialized Agents"]
    Mode --> Agent
```

- **Playbooks** (`skills/poteto-mode/playbooks/*.md`, 22 files) are step-by-step checklists for a task type such as bug fixing, feature work, investigation, or worktree cleanup. Playbooks have no slash command; `/poteto-mode` matches the request to a playbook and copies its steps into the todo list.
- **Active skills** (`skills/*/SKILL.md`, 44 skills where `user-invocable` defaults to `true`) are standalone capabilities invoked by the model when their description matches or directly by you via `/<skill-name>`.
- **Principles** (`skills/principle-*/SKILL.md`, 24 skills with `user-invocable: false`) are single-rule leaves. On Claude Code they are hidden from the slash menu; `poteto-mode` or a playbook reads the principle's `SKILL.md` when its trigger applies and cites it in the reply.
- **Agents** (`agents/*.md`, 4 subagent definitions) are specialized workers run via the `Agent` tool or in-session subagent: `poteto-agent` (coding/helper delegate for `poteto-mode`), `comment-sicko` (spawned by `no-comments` to strip redundant comments), `thermo-nuclear-review-subagent`, and `thermo-nuclear-code-quality-review-subagent` (run in parallel by `thermos`).

## 2. How it triggers

At session start, `hooks/hooks.json` runs `hooks/session-start.sh` on `startup|resume|clear|compact`.
Unless disabled (`session hook: off` in `pstack-models.md` or `PSTACK_SESSION_HOOK=off`), the script injects `hooks/session-start-context.md` (or the runtime-specific variant) into the session.

```mermaid
flowchart TD
    Start["Session open: SessionStart hook"] --> Check{"Edits >=2 files, design,<br/>unknown bug, or perf?"}
    Check -->|"Yes"| Mode["Enter poteto-mode"]
    Check -->|"Small 1-file task"| Direct["Work directly and verify"]
    Check -->|"Specific intent"| Skill["Enter skill directly:<br/>/tdd, /architect, /arena..."]
    Mode --> Match["Match 1 of 22 playbooks"]
    Match --> Steps["Copy steps to todo + invoke skills/principles"]
```

### Three main entry paths

1. **Automatic routing via `poteto-mode`**: per `hooks/session-start-context.md`, the agent must invoke `poteto-mode` whenever a task touches more than one file, changes a signature called elsewhere, involves a design or architecture choice, is a bug with an unknown cause, or is a performance issue. `skills/poteto-mode/SKILL.md` matches the task to a playbook and enforces its **Non-negotiables** (for example: `/deslop` before commit, `no-comments` before review, `unslop` and `technical-writing` for prose).
2. **Direct skill or playbook invocation**: when intent is already specific, `hooks/session-start-context.md` allows entering `/tdd`, `/architect`, `/how`, `/why`, `/arena`, `/interrogate` directly, or any `/<skill-name>`. Inside `/poteto-mode`, `skills/poteto-help/SKILL.md` documents direct playbook phrases: `"babysit this pr"`, `"land the stack"`, `"take over this branch"`, `"pause safely"`, `"full autopilot on this queue"`, `"stack them, don't ship"`, and `"run the eval playbook"`.
3. **Session autonomy overrides**: `skills/poteto-mode/SKILL.md` (`Autonomy`) defines `"Don't stop"`, `"going to bed"`, `"run until done"`, and `"be fully autonomous"` to keep the agent running through reversible steps without asking, pausing only on irreversible writes (force-push to shared branches, deploys, data deletion, customer messages).

If you forget a command or need setup guidance, use `/poteto-help` (`skills/poteto-help/SKILL.md`).
`/poteto-help` answers with guidance and a prompt to send without starting token-heavy work on its own.

## 3. Relationship map: playbooks, skills, principles, and agents

The relations below are read directly from the 22 files in `skills/poteto-mode/playbooks/` and the `Non-negotiables` section of `skills/poteto-mode/SKILL.md` (grep was used only to find candidates).
Every code-editing or doc-writing playbook also inherits `poteto-mode` baseline rules (`/deslop` before commit, `no-comments` before review, `unslop` + `technical-writing` for prose, `poteto-agent` for subagents).

### Code & Design

```mermaid
flowchart LR
    Feature["feature"] --> Architect["architect"]
    Feature --> Arena["arena"]
    Feature --> Interrogate["interrogate"]
    Feature --> PModel["principle-model-the-domain"]
    BugFix["bug-fix"] --> TDD["tdd"]
    BugFix --> Why["why"]
    Refactor["refactoring"] --> PMin["principle-minimize-reader-load"]
    Refactor --> OpenPR["opening-a-pr"]
    Visual["visual-parity"] --> OpenPR
    Proto["prototype"] --> PExhaust["principle-exhaust-the-design-space"]
```

- **`feature`**: calls `architect`, `arena` (when multiple valid shapes exist), `interrogate` (when design is contested), principles `principle-model-the-domain`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`, and runs `opening-a-pr` at the final step.
- **`bug-fix`**: uses `how`/`why` for tracing and regression history, `tdd` when a cheap local test exists, `architect` or `interrogate` after runtime evidence confirms the mechanism, `principle-sequence-verifiable-units`, and ends with `opening-a-pr`.
- **`refactoring`**: uses `architect`, `figure-it-out`, applies cleanup principles (`principle-foundational-thinking`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-migrate-callers-then-delete-legacy-apis`, `principle-subtract-before-you-add`, `principle-redesign-from-first-principles`, `principle-model-the-domain`, `principle-prove-it-works`, `principle-sequence-verifiable-units`), and ends with `opening-a-pr`.
- **`prototype`**: uses `architect` and `principle-exhaust-the-design-space`, then continues into `feature` if kept.
- **`visual-parity`**: applies `principle-separate-before-serializing-shared-state` across concurrent UI work, and ends with `opening-a-pr`.

### Investigation & Performance

```mermaid
flowchart LR
    Inv["investigation"] --> Why2["why (for rationale)"]
    Inv --> Unslop["unslop"]
    Inv -.->|"If code change needed"| BugFeat["bug-fix / feature"]
    Perf["perf-issue"] --> Bench["benchmark-checklist"]
    Perf --> Hill["hillclimb"]
    Perf --> OpenPR3["opening-a-pr"]
    Hill --> Lever["principle-build-the-lever"]
    Hill --> OpenPR3
    Foren["runtime/trace-forensics"] --> GuardCtx["principle-guard-the-context-window"]
    Foren -.->|"Once cause is known"| PerfBug["bug-fix / perf-issue"]
```

- **`investigation`**: applies `unslop` to the reply and `why` for rationale questions; if a code change follows, hands back to `bug-fix` or `feature` (does not invoke `how`, `architect`, or `babysit`).
- **`perf-issue`**: uses `architect`, `benchmark-checklist`, `principle-sequence-verifiable-units`, escalates to `hillclimb` for iterative optimization, and ends with `opening-a-pr`.
- **`hillclimb`**: combines `autonomous-run`, `perf-issue`, `benchmark-checklist`, `show-me-your-work`, principles (`principle-build-the-lever`, `principle-guard-the-context-window`, `principle-laziness-protocol`, `principle-prove-it-works`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`), and ends with `opening-a-pr`.
- **`runtime-forensics`** and **`trace-forensics`**: both apply `principle-guard-the-context-window` (offloading bulk logs to subagents), and both hand back to `bug-fix` or `perf-issue` once the cause is known.

### PR & Branch Delivery

```mermaid
flowchart LR
    OpenPR["opening-a-pr"] --> Deslop["deslop"]
    Ship["shipping"] -->|"Route watcher BLOCKERs"| BabysitPB["babysit playbook"]
    Clean["worktree-cleanup"] --> Lever2["principle-build-the-lever"]
    Clean --> GuardCtx2["principle-guard-the-context-window"]
```

- **`opening-a-pr`**: runs `deslop` before commit; does not start `why` or `babysit`.
- **`babysit` (playbook)**: supersedes the bundled `babysit` skill (`babysit.md:3`, `poteto-mode/SKILL.md:30`), so requests do not route to that skill.
- **`shipping`**: in step 5 (`shipping.md:15`), routes watcher `BLOCKER` reasons through `playbooks/babysit.md`.
- **`worktree-cleanup`**: uses `principle-build-the-lever`, `principle-encode-lessons-in-structure`, `principle-guard-the-context-window`, and `principle-prove-it-works` to verify active chats before deleting worktrees.

### Long-running & Multi-phase

```mermaid
flowchart LR
    AutoStack["autopilot-stack"] --> AutoFull["autopilot-full"]
    AutoStack --> OpenPR2["opening-a-pr"]
    AutoFull --> ShowWork["show-me-your-work"]
    AutoFull --> NoComm["no-comments"]
    NoComm --> Sicko["comment-sicko agent"]
    AutoFull --> Swarm["swarm"]
    Pickup["session-pickup"] --> GuardCtx3["principle-guard-the-context-window"]
```

- **`autonomous-run`**: pairs `show-me-your-work` with `principle-sequence-verifiable-units`.
- **`autopilot-full`**: combines `opening-a-pr`, `babysit`, `shipping`, `deslop`, `no-comments` (spawning `comment-sicko`), `ketchup`, `show-me-your-work`, and `swarm`.
- **`autopilot-stack`**: drives stacked PR queues via `autopilot-full` and `opening-a-pr`.
- **`multi-phase-plan`**: structures verifiable phases using `principle-sequence-verifiable-units` and `prototype`.
- **`pause-safely`**: writes a handoff checkpoint via `resume-storage.md` / `resume.mjs` (does not invoke `show-me-your-work`).
- **`session-pickup`**: restores context with `principle-guard-the-context-window` and `principle-prove-it-works`.

### Meta, Eval & Standalone Agents

```mermaid
flowchart LR
    Eval["eval"] --> Arena2["arena"]
    Auth["authoring-a-skill"] --> Encode["principle-encode-lessons-in-structure"]
    Auth --> OpenPR4["opening-a-pr"]
    Thermos["thermos"] --> TNR["thermo-nuclear-review-subagent"]
    Thermos --> TNCQ["thermo-nuclear-code-quality-review-subagent"]
```

- **`authoring-a-skill`**: applies `principle-encode-lessons-in-structure` and ends with `opening-a-pr`.
- **`eval`**: runs blind multi-model evaluations via `arena`.
- **`thermos`**: standalone review skill that runs `thermo-nuclear-review-subagent` and `thermo-nuclear-code-quality-review-subagent` in parallel.

## 4. What to use by situation

| Situation | What to type or ask | Playbook / Skill that runs |
|---|---|---|
| Understand code or rationale | `"how does X work"`, `"why is X shaped this way"`, or `/teach` | `how`, `why`, `teach`; deeper dives run `investigation` |
| Fix a bug | Describe error + repro (or `/tdd` for test-first) | `poteto-mode` -> `bug-fix` (`tdd`, `why`, `architect`, `opening-a-pr`) |
| Optimize performance | Describe bottleneck + current baseline | `poteto-mode` -> `perf-issue` -> `hillclimb` + `benchmark-checklist` |
| Build a feature | Goal + checkable done criteria, or `/architect` first | `poteto-mode` -> `feature` (`architect`, `arena`, `interrogate`) |
| Compare approaches | `/arena <problem>` or `/interrogate <design>` | `arena` (cross-judged variants), `interrogate` (multi-model challenge) |
| Overnight / autopilot run | `"full autopilot on this queue"` or `"run until done"` | `autopilot-full`, `autopilot-stack`, `autonomous-run` + `show-me-your-work` |
| Review PR / prep for merge | `/thermos`, `/no-comments`, `"babysit this pr"`, `"land the stack"` | `thermos`, `no-comments`, `babysit`, `shipping`, `make-pr-easy-to-review` |
| Write docs, RFC, PR body | `/technical-writing` or `/unslop` | `technical-writing` + `unslop` |
| End or resume a session | `/reflect`, `/recall`, `"pause safely"`, `"take over this branch"` | `reflect`, `recall`, `pause-safely`, `session-pickup` |

## 5. pstack in this repo (Bank + Orca + Lead)

This repository overrides default pstack steps with two extension playbooks in `prompts/pstack/` to integrate with the memory bank and Orca dispatch.
See [Orchestration](orchestration.md) for Orca mechanics, queues, and worker lifecycle.

### Two extension layers: `bank.md` and `orca.md`

- **`prompts/pstack/bank.md`** extends 8 playbooks (`feature`, `bug-fix`, `refactoring`, `opening-a-pr`, `shipping`, `pause-safely`, `session-pickup`, `autopilot-full`):
  - Places worktrees at `.worktrees/<branch>` off `origin/<default-branch>` instead of `isolation: "worktree"`.
  - Replaces rebasing pushed branches with liberal commits and merging `origin/<default-branch>` before opening a PR.
  - Enforces backlog status updates (`prompts/protocol/kanban.md`), session logs (`prompts/protocol/log.md`), an `## Asked vs delivered` table in PR bodies, and one-PR-per-approval merges (removing the worktree after merge).
  - Stores handoffs in the session log's `Handoff:` section instead of pstack's resume checkpoint directory; in autopilot queues, reversible choices are self-resolved with a `DEFAULT:` backlog comment.
- **`prompts/pstack/orca.md`** extends 5 playbooks (`feature`, `bug-fix`, `refactoring`, `perf-issue`, `autopilot-full`):
  - Replaces bundled coding subagent steps with `orca orchestration worker-start` when `prompts/protocol/dispatch.md` routes a role to another CLI.
  - Applies per-CLI model and effort flags from `prompts/pstack/models.md` (`claude` uses `--model ... --effort`, `opencode` uses `provider/model` with no `--effort`, `agy` composes `<base-name>-<level>`), handles `agy` quota switching, and verifies attribution via `worker.startOptions.launch.effective`.
  - In `autopilot-full`, dispatches one Orca `/lead` per ready item in `.worktrees/<id>` instead of background subagents (due to `no-nested-subagent`).

### Preset → CLI per role (`prompts/protocol/dispatch.md`)

| Preset | `lead` | `implementer` | `reviewer` | `thinker` | `researcher` |
|---|---|---|---|---|---|
| `cheap` (default) | `claude` | `agy` | `agy` | `agy` | `agy` |
| `cross-family` | `claude` | `opencode` | `agy` | `claude` | `agy` |
| `claude-only` | `claude` | `claude` | `claude` | `claude` | `claude` |

An `agy` task that writes directly to the bank is routed to `opencode`.
Concrete model names per role (`feature, refactoring`, `bug-fix`, `perf-issue`, `reviewer`, `escalation`, `claude lead`) live in `prompts/pstack/models.md`.

### `poteto-mode` vs `/lead`: who runs what

| Work / Playbook | Where it runs | CLI & Notes |
|---|---|---|
| `implementer` (in `feature`, `bug-fix`, `refactoring`, `perf-issue`) | Orca worker (dispatched by `/lead` or coordinator) | Preset `implementer` CLI; 2 failed reviews escalate to the `escalation` row of `prompts/pstack/models.md` |
| `reviewer` (independent of diff author) | Orca worker | Preset `reviewer` CLI, reading `prompts/agents/reviewer.md` |
| `no-comments`, `/thermos` | In-session Claude | Per `prompts/pstack/orca.md`: "`no-comments` and `/thermos` stay in-session" |
| `arena` | In-session Claude | Uses `arena` skill subagents (unverified for dedicated Orca routing in `orca.md`) |
| `investigation` | In-session Claude | Stays in-session until `investigation-cross-cli` lands |

### Dispatcher vs Lead vs Brainstormer

- **`/brainstormer`** (`prompts/commands/brainstormer/SKILL.md`): runs in the main checkout to clarify goals into checkable finish lines, creates backlog items, and sends `--type handoff` to the dispatcher on your confirmation. Creates no worktree, edits no repo file, starts no worker.
- **`/dispatcher`** (`prompts/commands/dispatcher/SKILL.md`): receives items from you or a brainstormer, picks the preset (`cheap` default), spawns one Orca `/lead` per item, owns kanban lane transitions (`--by dispatcher`), and collects merge-ready PRs for your per-PR merge approval.
- **`/lead`** (`prompts/commands/lead/SKILL.md`): runs one backlog item end to end up to a merge-ready PR (never merges). Invokes `poteto-mode` with `bank.md` and `orca.md`, dispatches `implementer`/`reviewer` via Orca, and edits only the backlog item, session log, and child/default-branch merges.

To pass autopilot behavior to `/lead`, include the override phrase directly in the dispatch prompt or `/lead` invocation (for example, `"/lead <item-id> — run until done, be fully autonomous"`), because `lead` invokes `poteto-mode` and honors `skills/poteto-mode/SKILL.md` session overrides.

## 6. Full catalog of 68 skills

### Review & Verification (12)

- **`blast-radius`** (`skills/blast-radius/SKILL.md`): use when checking what a diff could break outside itself and proving safety by running real code.
- **`create-formal-verification-skill`** (`skills/create-formal-verification-skill/SKILL.md`): use when generating a project-local formal verification skill (TLA+, model checking) for races or invariants.
- **`create-verification-skill`** (`skills/create-verification-skill/SKILL.md`): use when a project lacks a scripted driver skill to exercise the app like a user.
- **`deslop`** (`skills/deslop/SKILL.md`): use before commit to strip AI-generated slop and clean up code style.
- **`interrogate`** (`skills/interrogate/SKILL.md`): use for multi-model adversarial review of a design or diff where only run-proven findings survive.
- **`maintain-formal-verification-skill`** (`skills/maintain-formal-verification-skill/SKILL.md`): use after code changes to resync formal models and separate code bugs from model drift.
- **`maintain-verification-skill`** (`skills/maintain-verification-skill/SKILL.md`): use periodically to audit and align a project's verification skill with the live app.
- **`no-comments`** (`skills/no-comments/SKILL.md`): use before review to spawn `comment-sicko` and remove redundant comments or workaround code.
- **`tdd`** (`skills/tdd/SKILL.md`): use when asked for test-first development or when a bug has a cheap local test target.
- **`thermo-nuclear-code-quality-review`** (`skills/thermo-nuclear-code-quality-review/SKILL.md`): use for a strict maintainability audit covering file size, structure, and complexity.
- **`thermo-nuclear-review`** (`skills/thermo-nuclear-review/SKILL.md`): use for a deep branch diff audit covering bugs, breaking changes, security, and feature-gate leaks.
- **`thermos`** (`skills/thermos/SKILL.md`): use to run both thermo-nuclear review subagents in parallel and synthesize their findings.

### Design & Architecture (9)

- **`architect`** (`skills/architect/SKILL.md`): use when sketching types, signatures, and module boundaries before writing cross-boundary code.
- **`arena`** (`skills/arena/SKILL.md`): use to spawn N parallel candidates on the same brief and graft the best parts via cross-judging.
- **`benchmark-checklist`** (`skills/benchmark-checklist/SKILL.md`): use before trusting or reporting a performance number (checks limiters, repeatability, noise).
- **`how`** (`skills/how/SKILL.md`): use to explain how code works today or where new code belongs in the architecture.
- **`statechart`** (`skills/statechart/SKILL.md`): use to check a TLA+ state model and render a Mermaid statechart with shortest paths to rule violations.
- **`swarm`** (`skills/swarm/SKILL.md`): use to fan out parallel workers over slices or a race and aggregate one report.
- **`teach`** (`skills/teach/SKILL.md`): use for a plain explanation of a subsystem by combining `how` and `why`.
- **`typescript-best-practices`** (`skills/typescript-best-practices/SKILL.md`): use when reading or editing `.ts` or `.tsx` files.
- **`why`** (`skills/why/SKILL.md`): use to trace design rationale, threshold origins, or regression history.

### Long-running & Context (6)

- **`figure-it-out`** (`skills/figure-it-out/SKILL.md`): use for large migrations or multi-part work that no narrower playbook fits.
- **`ketchup`** (`skills/ketchup/SKILL.md`): use to catch up on what changed in the current chat and list items waiting on your decision.
- **`ketchup-video`** (`skills/ketchup-video/SKILL.md`): use for a `ketchup` summary rendered as a short subtitled slide video.
- **`poteto-mode`** (`skills/poteto-mode/SKILL.md`): use to run the main pstack orchestrator (playbook matching, subagent routing, principles).
- **`recall`** (`skills/recall/SKILL.md`): use to reconstruct recent working context from chats and shared records on a topic.
- **`show-me-your-work`** (`skills/show-me-your-work/SKILL.md`): use during long or unattended runs to keep a reviewable TSV decision log.

### Writing & Clarity (6)

- **`bro`** (`skills/bro/SKILL.md`): use to restate the last message in plain human language with no jargon.
- **`in-your-own-words`** (`skills/in-your-own-words/SKILL.md`): use before starting so the agent restates your goal and problem in its own words.
- **`reframe`** (`skills/reframe/SKILL.md`): use to borrow expert terminology from neighboring fields and rewrite your problem description.
- **`sharpen`** (`skills/sharpen/SKILL.md`): use to deepen a prompt's rigor before sending it for execution (returns the prompt without running the task).
- **`technical-writing`** (`skills/technical-writing/SKILL.md`): use when writing or reviewing docs, RFCs, READMEs, PR descriptions, or commit messages.
- **`unslop`** (`skills/unslop/SKILL.md`): use to strip AI writing tells from any prose.

### Git & PR (6)

- **`babysit`** (`skills/babysit/SKILL.md`): use after opening a PR to fix failing CI, handle straightforward comments, and reach merge-ready state.
- **`fix-ci`** (`skills/fix-ci/SKILL.md`): use when PR checks fail and need log inspection and targeted fixes.
- **`fix-merge-conflicts`** (`skills/fix-merge-conflicts/SKILL.md`): use to resolve merge conflicts non-interactively and revalidate build and tests.
- **`get-pr-comments`** (`skills/get-pr-comments/SKILL.md`): use to fetch and summarize review comments on the active PR.
- **`make-pr-easy-to-review`** (`skills/make-pr-easy-to-review/SKILL.md`): use to clean noisy commit history, improve PR descriptions, and add reviewer guidance.
- **`what-did-i-get-done`** (`skills/what-did-i-get-done/SKILL.md`): use to summarize authored commits over a chosen time period.

### Learning & Meta (5)

- **`automate-me`** (`skills/automate-me/SKILL.md`): use to turn your working preferences into a personal `-mode` skill.
- **`correct`** (`skills/correct/SKILL.md`): use when agents repeat a mistake to lock it out via architecture, types, lint, or tests.
- **`poteto-help`** (`skills/poteto-help/SKILL.md`): use for pstack setup help, picking a skill or playbook, or fixing a drifted run.
- **`reflect`** (`skills/reflect/SKILL.md`): use after a session to turn transcript lessons into concrete edits on existing skills.
- **`setup-pstack`** (`skills/setup-pstack/SKILL.md`): use to configure per-role models, default effort, or toggle the `SessionStart` hook.

### Principles — 24 passive rules (`skills/principle-*/SKILL.md`)

These have `user-invocable: false`; you steer by naming the principle or let `poteto-mode` read them when conditions match:

- **`principle-attack-the-premise`**: use when two or more fixes sharing one premise fail the same gate; write and test the premise directly.
- **`principle-boundary-discipline`**: use when wiring validation or adapters; concentrate guards at boundaries and keep core logic pure.
- **`principle-build-the-lever`**: use on non-trivial work; build the script or tool that performs or proves the work instead of doing it by hand.
- **`principle-encode-lessons-in-structure`**: use when repeating the same instruction; encode it as a lint, check, or script.
- **`principle-exhaust-the-design-space`**: use for novel UI or architectural decisions; build 2-3 competing prototypes and compare before committing.
- **`principle-experience-first`**: use on UX or scope tradeoffs; prefer user delight and fewer polished features over convenience.
- **`principle-explain-the-number`**: use before trusting or reporting a measured number; find its limiter and rule out measurement artifacts.
- **`principle-fix-root-causes`**: use when debugging; trace to the first place the system went wrong rather than guarding symptoms.
- **`principle-foundational-thinking`**: use before writing logic; settle core data structures and shared state first.
- **`principle-guard-the-context-window`**: use when context fills up; route bulk reads and outputs to subagents.
- **`principle-laziness-protocol`**: use when refactoring or tempted to add layers; bias toward deletion and the smallest fix.
- **`principle-make-operations-idempotent`**: use for commands or loops amid crashes and retries; converge to the same end state.
- **`principle-migrate-callers-then-delete-legacy-apis`**: use when changing an internal API; migrate all callers and delete the old API in one wave.
- **`principle-minimize-reader-load`**: use when code is hard to trace; collapse single-caller wrappers and shrink mutable scope.
- **`principle-model-the-domain`**: use when logic branches heavily or repeats shape assumptions; encode it in a state machine, table, or typed model.
- **`principle-never-block-on-the-human`**: use when tempted to ask confirmation on reversible work; proceed and report the result.
- **`principle-outcome-oriented-execution`**: use in phased rewrites; converge on the target architecture instead of keeping throwaway compatibility layers.
- **`principle-prove-it-works`**: use before declaring done; verify against the real artifact rather than a proxy or green compile.
- **`principle-redesign-from-first-principles`**: use when integrating a new requirement; redesign as if it were foundational from day one.
- **`principle-separate-before-serializing-shared-state`**: use when concurrent actors may write the same file, branch, or key; eliminate sharing first.
- **`principle-sequence-verifiable-units`**: use for multi-step sweeps or stacked PRs; break into verifiable units checked one by one.
- **`principle-subtract-before-you-add`**: use before adding or refactoring; remove dead code and redundant validators first.
- **`principle-test-behavior-not-implementation`**: use when writing or keeping tests; assert observable behavior, not internals.
- **`principle-type-system-discipline`**: use when designing types or signatures; make illegal states unrepresentable and parse at boundaries.
