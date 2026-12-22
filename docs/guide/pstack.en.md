# pstack: playbooks, skills, principles, and agents

!!! abstract "10-second summary"
    **pstack** (pinned at `0.9.155` in `prompts/pstack/version`) is the workflow plugin that guides agents from request intake through verified PR delivery, comprising **22** playbooks, **44** active skills, **24** passive principles, and **4** specialized agents.
    In this repository, `prompts/pstack/bank.md` integrates the workflow with the memory bank and `prompts/pstack/orca.md` routes execution steps to in-session subagents or Orca workers via `prompts/protocol/dispatch.md`.
    Authoritative definitions live in `~/.claude/plugins/cache/pstack-claude/pstack/0.9.155/`.

## Four components of pstack

<div class="grid cards" markdown>

-   :material-playlist-check:{ .lg } **22 Playbooks (`skills/poteto-mode/playbooks/*.md`)**

    ---

    Step-by-step checklists per task type (bug fixing, feature work, investigation, worktree cleanup).
    Playbooks have no slash command; `/poteto-mode` matches the request and copies steps into the todo list.

-   :material-flash-outline:{ .lg } **44 Active Skills (`skills/*/SKILL.md`)**

    ---

    Standalone capabilities where `user-invocable` defaults to `true`.
    Invoked by the model when their description matches, or directly by you via `/<skill-name>`.

-   :material-compass-outline:{ .lg } **24 Principles (`skills/principle-*/SKILL.md`)**

    ---

    Single-rule leaves with `user-invocable: false`, hidden from the Claude Code slash menu.
    `poteto-mode` or a playbook reads them when their trigger applies and cites them in the reply.

-   :material-robot-outline:{ .lg } **4 Specialized Agents (`agents/*.md`)**

    ---

    Workers run via the `Agent` tool or in-session subagent: `poteto-agent`, `comment-sicko`, `thermo-nuclear-review-subagent`, and `thermo-nuclear-code-quality-review-subagent`.

</div>

## How does a run start and flow?

At session start, `hooks/hooks.json` runs `hooks/session-start.sh` on `startup|resume|clear|compact`.
Unless disabled, the script injects `hooks/session-start-context.md` (or the runtime-specific variant) to drive the routing flow below.

```mermaid
flowchart TD
    Start["Session open: SessionStart hook"]:::hook --> Check{"Edits >=2 files, design,<br/>unknown bug, or perf?"}
    Check -->|"Yes"| Mode["Enter poteto-mode"]:::mode
    Check -->|"Small 1-file task"| Direct["Work directly and verify"]:::skill
    Check -->|"Specific intent"| Skill["Enter skill directly:<br/>/tdd, /architect, /arena..."]:::skill
    Mode --> Match["Match 1 of 22 playbooks"]:::playbook
    Match --> Steps["Copy steps to todo + invoke skills/principles"]:::principle
    Steps --> Agent["Delegate via subagent / Orca worker"]:::agent
```

### Three main entry paths

1. **Automatic routing via `poteto-mode`**: per `hooks/session-start-context.md`, the agent must invoke `poteto-mode` whenever a task touches more than one file, changes a signature called elsewhere, involves a design or architecture choice, is a bug with an unknown cause, or is a performance issue.
2. **Direct skill or playbook invocation**: when intent is already specific, `hooks/session-start-context.md` allows entering `/tdd`, `/architect`, `/how`, `/why`, `/arena`, `/interrogate` directly, or any `/<skill-name>`. Inside `/poteto-mode`, `skills/poteto-help/SKILL.md` documents direct playbook phrases: `"babysit this pr"`, `"land the stack"`, `"take over this branch"`, `"pause safely"`, `"full autopilot on this queue"`, `"stack them, don't ship"`, and `"run the eval playbook"`.
3. **Session autonomy overrides**: `skills/poteto-mode/SKILL.md` (`Autonomy`) defines `"Don't stop"`, `"going to bed"`, `"run until done"`, and `"be fully autonomous"` to keep the agent running through reversible steps without asking.

If you forget a command or need setup guidance, use `/poteto-help` (`skills/poteto-help/SKILL.md`); it answers with guidance and a prompt to send without starting token-heavy work on its own.

!!! tip "Default constraints on every code or doc playbook"
    `skills/poteto-mode/SKILL.md` enforces **Non-negotiables** (`/deslop` before commit, `no-comments` before review, `unslop` and `technical-writing` for prose) and **Subagents** defaults (`pstack:poteto-agent`).

!!! warning "Disabling the `SessionStart` hook"
    You can disable session-start context injection with `session hook: off` in `pstack-models.md` or by setting `PSTACK_SESSION_HOOK=off`.

!!! danger "Irreversible actions always stop and ask"
    Even under session autonomy overrides (`"Don't stop"`, `"run until done"`), the agent never runs irreversible writes such as force-pushing shared branches, deploying, deleting data, or sending customer messages without confirmation.

### Worked example: a `feature` task from prompt to PR

=== "1. Hook injection & routing"

    You open a session and ask to add a new CLI flag spanning 3 files.
    The `SessionStart` hook has injected `hooks/session-start-context.md`, which sees more than one file touched and routes the agent into `poteto-mode`.

=== "2. Matching the `feature` playbook"

    `poteto-mode` matches the request to the `feature` playbook (`skills/poteto-mode/playbooks/feature.md`) and copies its steps into the todo list.
    The playbook activates its core principles (`principle-model-the-domain`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`).

=== "3. Design & implementation"

    The agent runs `architect` to settle function boundaries first, then delegates code writing to `poteto-agent` (or an Orca `implementer` worker under `/lead`).
    If multiple valid shapes exist or the design is contested, this step can invoke `arena` or `interrogate`.

=== "4. Cleanup & opening the PR"

    Before committing, Non-negotiables run `/deslop` to strip AI slop and `no-comments` (spawning `comment-sicko`) before review.
    Finally, `opening-a-pr` commits, merges `origin/<default-branch>` (per `bank.md`), and opens the PR.

## Which playbook runs when?

Playbooks have no slash command; inside `/poteto-mode`, describing the task or using an official trigger phrase from `skills/poteto-help/SKILL.md` picks one of the 22 playbooks below.

| Playbook | When to use | What to type or ask |
|---|---|---|
| `investigation` | Read-only cited explanation or recommendation | Describe the question, e.g. `"why is X shaped this way"` (`"how does X work"` usually runs `/how` directly) |
| `bug-fix` | Fix a bug with an unknown cause or regression | Describe the bug and repro (`"fix this bug: ..."` / `"repro: ..."`) |
| `perf-issue` | One-off performance bottleneck fix | Describe the bottleneck and current baseline |
| `hillclimb` | Sustained iterative improvement of one metric | `"hillclimb <metric> toward <target>"` (one change, one measurement) |
| `runtime-forensics` | Diagnose a live process (CPU, heap, CDP trace) | `"profile this live process"` or `"capture a heap/CPU trace"` |
| `trace-forensics` | Diagnose an existing trace or capture file | `"analyze this cpuprofile / trace / spindump"` |
| `feature` | Build new behavior across files or boundaries | State the goal and checkable done criteria |
| `refactoring` | Restructure code without changing behavior | `"refactor <module> keeping behavior unchanged"` |
| `prototype` | Settle a design fork with throwaway code first | `"prototype 2-3 approaches for <problem>"` |
| `visual-parity` | Achieve pixel-exact UI equivalence via image diff | `"match <target UI> with visual parity"` |
| `authoring-a-skill` | Create or modify a `SKILL.md` workflow | `"/poteto-mode write a skill for <workflow>"` (official) |
| `eval` | Run a blind multi-model experiment on a skill | `"run the eval playbook"` (official) |
| `babysit` | Drive an open PR to merge-ready (without merging) | `"babysit this pr"` or `"check on pr 123"` (official) |
| `shipping` | Verify and land a green PR stack | `"land the stack"` (official) |
| `autonomous-run` | Drive one task to a checkable exit predicate | `"run until <predicate> is true"` |
| `autopilot-full` | Drain a queue of ready items via per-PR owners | `"full autopilot on this queue"` (official) |
| `autopilot-stack` | Drive a stacked PR queue without merging | `"stack them, don't ship"` (official) |
| `session-pickup` | Resume work from a prior handoff or branch | `"take over this branch"` (official) |
| `pause-safely` | Stop cleanly at a boundary and write a handoff | `"pause safely"` (official) |
| `multi-phase-plan` | Produce an auditable multi-PR plan without coding | `"write a multi-phase plan for <goal>"` |
| `worktree-cleanup` | Audit and prune unused worktrees and simulators | `"clean up old worktrees"` |
| `opening-a-pr` | Finalize, deslop, and open a PR | Runs automatically at the end of code/skill playbooks |

### Relationship map: playbooks, skills, principles, and agents

The relations below are read directly from the 22 files in `skills/poteto-mode/playbooks/` and `skills/poteto-mode/SKILL.md`.
Expand each `??? info` block below a diagram for the exact skill and principle bindings per playbook.

#### Code & Design

```mermaid
flowchart LR
    Feature["feature"]:::playbook --> Architect["architect"]:::skill
    Feature --> Arena["arena"]:::skill
    Feature --> Interrogate["interrogate"]:::skill
    Feature --> OpenPR["opening-a-pr"]:::playbook
    Proto["prototype"]:::playbook --> Architect
    Proto -.-> Feature
    Visual["visual-parity"]:::playbook --> OpenPR
```

```mermaid
flowchart LR
    BugFix["bug-fix"]:::playbook --> HowWhy["how / why"]:::skill
    BugFix --> TDD["tdd"]:::skill
    BugFix --> Architect2["architect"]:::skill
    BugFix --> Interrogate2["interrogate"]:::skill
    BugFix --> OpenPR2["opening-a-pr"]:::playbook
    Refactor["refactoring"]:::playbook --> Architect2
    Refactor --> FigureOut["figure-it-out"]:::skill
    Refactor --> OpenPR2
```

??? info "Skill & principle details for Code & Design"
    - **`feature`**: calls `architect`, `arena` (when multiple valid shapes exist), `interrogate` (when design is contested), principles `principle-model-the-domain`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`, and runs `opening-a-pr` at the final step.
    - **`bug-fix`**: uses `how`/`why` for tracing and regression history, `tdd` when a cheap local test exists, `architect` or `interrogate` after runtime evidence confirms the mechanism, `principle-sequence-verifiable-units`, and ends with `opening-a-pr`.
    - **`refactoring`**: uses `architect`, `figure-it-out`, applies 9 cleanup principles (`principle-foundational-thinking`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-migrate-callers-then-delete-legacy-apis`, `principle-subtract-before-you-add`, `principle-redesign-from-first-principles`, `principle-model-the-domain`, `principle-prove-it-works`, `principle-sequence-verifiable-units`), and ends with `opening-a-pr`.
    - **`prototype`**: uses `architect` and `principle-exhaust-the-design-space`, then continues into `feature` if kept.
    - **`visual-parity`**: applies `principle-separate-before-serializing-shared-state` across concurrent UI work, and ends with `opening-a-pr`.

#### Investigation & Performance

```mermaid
flowchart LR
    Inv["investigation"]:::playbook --> Why2["why"]:::skill
    Inv --> Unslop["unslop"]:::skill
    Inv -.->|"Code change needed"| BugFeat["bug-fix / feature"]:::playbook
    Foren["runtime/trace-forensics"]:::playbook --> GuardCtx["principle-guard-the-context-window"]:::principle
    Foren -.->|"Cause known"| PerfBug["bug-fix / perf-issue"]:::playbook
```

```mermaid
flowchart LR
    Perf["perf-issue"]:::playbook --> Bench["benchmark-checklist"]:::skill
    Perf --> Hill["hillclimb"]:::playbook
    Perf --> OpenPR3["opening-a-pr"]:::playbook
    Hill --> AutoRun["autonomous-run"]:::playbook
    Hill --> Lever["principle-build-the-lever"]:::principle
    Hill --> OpenPR3
```

??? info "Skill & principle details for Investigation & Performance"
    - **`investigation`**: applies `unslop` to the reply and `why` for rationale questions; if a code change follows, hands back to `bug-fix` or `feature` (does not invoke `how`, `architect`, or `babysit`).
    - **`perf-issue`**: uses `architect`, `benchmark-checklist`, `principle-sequence-verifiable-units`, escalates to `hillclimb` for iterative optimization, and ends with `opening-a-pr`.
    - **`hillclimb`**: combines `autonomous-run`, `benchmark-checklist`, `show-me-your-work`, principles (`principle-build-the-lever`, `principle-guard-the-context-window`, `principle-laziness-protocol`, `principle-prove-it-works`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`), and ends with `opening-a-pr`.
    - **`runtime-forensics`** and **`trace-forensics`**: both apply `principle-guard-the-context-window` (offloading bulk logs to subagents), and both hand back to `bug-fix` or `perf-issue` once the cause is known.

#### PR & Branch Delivery

```mermaid
flowchart LR
    OpenPR["opening-a-pr"]:::playbook --> Deslop["deslop"]:::skill
    Ship["shipping"]:::playbook -->|"Route BLOCKERs"| BabysitPB["babysit playbook"]:::playbook
    Clean["worktree-cleanup"]:::playbook --> Lever2["principle-build-the-lever"]:::principle
    Clean --> GuardCtx2["principle-guard-the-context-window"]:::principle
```

!!! warning "The `babysit` playbook supersedes the `babysit` skill"
    The `babysit` playbook supersedes the bundled `babysit` skill (`babysit.md:3`, `poteto-mode/SKILL.md:30`), so requests inside `poteto-mode` do not route to that skill.

??? info "Details for `opening-a-pr`, `shipping`, and `worktree-cleanup`"
    - **`opening-a-pr`**: runs `deslop` before commit; does not start `why` or `babysit`.
    - **`shipping`**: in step 5 (`shipping.md:15`), routes watcher `BLOCKER` reasons through `playbooks/babysit.md`.
    - **`worktree-cleanup`**: uses `principle-build-the-lever`, `principle-encode-lessons-in-structure`, `principle-guard-the-context-window`, and `principle-prove-it-works` to verify active chats before deleting worktrees.

#### Long-running, Multi-phase, Meta & Eval

```mermaid
flowchart LR
    AutoStack["autopilot-stack"]:::playbook --> AutoFull["autopilot-full"]:::playbook
    AutoStack --> OpenPR2["opening-a-pr"]:::playbook
    AutoFull --> OpenPR2
    AutoFull --> Babysit["babysit"]:::playbook
    AutoFull --> Shipping["shipping"]:::playbook
    AutoFull --> Swarm["swarm"]:::skill
    AutoFull --> NoComm["no-comments"]:::skill
    NoComm --> Sicko["comment-sicko"]:::agent
```

```mermaid
flowchart LR
    Pickup["session-pickup"]:::playbook --> GuardCtx3["principle-guard-the-context-window"]:::principle
    Eval["eval"]:::playbook --> Arena2["arena"]:::skill
    Auth["authoring-a-skill"]:::playbook --> Encode["principle-encode-lessons-in-structure"]:::principle
    Auth --> OpenPR4["opening-a-pr"]:::playbook
    Thermos["thermos"]:::skill --> TNR["thermo-nuclear-review-subagent"]:::agent
    Thermos --> TNCQ["thermo-nuclear-code-quality-review-subagent"]:::agent
```

??? info "Details for Long-running, Multi-phase, Meta & Eval"
    - **`autonomous-run`**: pairs `show-me-your-work` with `principle-sequence-verifiable-units`.
    - **`autopilot-full`**: combines `opening-a-pr`, `babysit`, `shipping`, `deslop`, `no-comments` (spawning `comment-sicko`), `ketchup`, `show-me-your-work`, and `swarm`.
    - **`autopilot-stack`**: drives stacked PR queues via `autopilot-full` and `opening-a-pr`.
    - **`multi-phase-plan`**: structures verifiable phases using `principle-sequence-verifiable-units` and `prototype`.
    - **`pause-safely`**: writes a handoff checkpoint via `resume-storage.md` / `resume.mjs` (does not invoke `show-me-your-work`); in this repo, `prompts/pstack/bank.md` replaces `resume.mjs` with the session log's `Handoff:` section.
    - **`session-pickup`**: restores context with `principle-guard-the-context-window` and `principle-prove-it-works`.
    - **`authoring-a-skill`**: applies `principle-encode-lessons-in-structure` and ends with `opening-a-pr`.
    - **`eval`**: runs blind multi-model evaluations via `arena`.
    - **`thermos`**: standalone review skill that runs `thermo-nuclear-review-subagent` and `thermo-nuclear-code-quality-review-subagent` in parallel.

## Which skills exist and which principles bind?

For targeted standalone tasks outside a full playbook, invoke active skills directly: `/architect` (sketch types/boundaries), `/tdd` (test-first), `/arena` (parallel bakeoff), `/interrogate` (adversarial review), `/thermos` or `/no-comments` (pre-merge audits), `/technical-writing` + `/unslop` (docs/PR prose), and `/reflect` or `/recall` (session lessons and context).

The 24 **Principles** (`skills/principle-*/SKILL.md`) have `user-invocable: false`; you steer by naming the principle or let `poteto-mode` read them when conditions match.

??? info "Review & Verification (12 skills)"
    - **`blast-radius`** (`skills/blast-radius/SKILL.md`): check what a diff could break outside itself and prove safety by running real code.
    - **`create-formal-verification-skill`** (`skills/create-formal-verification-skill/SKILL.md`): generate a project-local formal verification skill (TLA+, model checking) for races or invariants.
    - **`create-verification-skill`** (`skills/create-verification-skill/SKILL.md`): create a scripted driver skill to exercise the app like a user.
    - **`deslop`** (`skills/deslop/SKILL.md`): run before commit to strip AI-generated slop and clean up code style.
    - **`interrogate`** (`skills/interrogate/SKILL.md`): multi-model adversarial review of a design or diff where only run-proven findings survive.
    - **`maintain-formal-verification-skill`** (`skills/maintain-formal-verification-skill/SKILL.md`): resync formal models after code changes and separate code bugs from model drift.
    - **`maintain-verification-skill`** (`skills/maintain-verification-skill/SKILL.md`): periodically audit and align a project's verification skill with the live app.
    - **`no-comments`** (`skills/no-comments/SKILL.md`): run before review to spawn `comment-sicko` and remove redundant comments or workaround code.
    - **`tdd`** (`skills/tdd/SKILL.md`): test-first development (red-green-refactor) or when a bug has a cheap local test target.
    - **`thermo-nuclear-code-quality-review`** (`skills/thermo-nuclear-code-quality-review/SKILL.md`): strict maintainability audit covering file size, structure, and complexity.
    - **`thermo-nuclear-review`** (`skills/thermo-nuclear-review/SKILL.md`): deep branch diff audit covering bugs, breaking changes, security, and feature-gate leaks.
    - **`thermos`** (`skills/thermos/SKILL.md`): run both thermo-nuclear review subagents in parallel and synthesize their findings.

??? info "Design & Architecture (9 skills)"
    - **`architect`** (`skills/architect/SKILL.md`): sketch types, signatures, and module boundaries before writing cross-boundary code.
    - **`arena`** (`skills/arena/SKILL.md`): spawn N parallel candidates on the same brief and graft the best parts via cross-judging.
    - **`benchmark-checklist`** (`skills/benchmark-checklist/SKILL.md`): vet limiters, repeatability, and noise before trusting or reporting a performance number.
    - **`how`** (`skills/how/SKILL.md`): explain how code works today or where new code belongs in the architecture.
    - **`statechart`** (`skills/statechart/SKILL.md`): check a TLA+ state model and render a Mermaid statechart with shortest paths to rule violations.
    - **`swarm`** (`skills/swarm/SKILL.md`): fan out parallel workers over slices or a race and aggregate one report.
    - **`teach`** (`skills/teach/SKILL.md`): give a plain explanation of a subsystem by combining `how` and `why`.
    - **`typescript-best-practices`** (`skills/typescript-best-practices/SKILL.md`): use when reading or editing `.ts` or `.tsx` files.
    - **`why`** (`skills/why/SKILL.md`): trace design rationale, threshold origins, or regression history.

??? info "Long-running & Context (6 skills)"
    - **`figure-it-out`** (`skills/figure-it-out/SKILL.md`): large migrations or multi-part work that no narrower playbook fits.
    - **`ketchup`** (`skills/ketchup/SKILL.md`): catch up on what changed in the current chat and list items waiting on your decision.
    - **`ketchup-video`** (`skills/ketchup-video/SKILL.md`): a `ketchup` summary rendered as a short subtitled slide video.
    - **`poteto-mode`** (`skills/poteto-mode/SKILL.md`): run the main pstack orchestrator (playbook matching, subagent routing, principles).
    - **`recall`** (`skills/recall/SKILL.md`): reconstruct recent working context from chats and shared records on a topic.
    - **`show-me-your-work`** (`skills/show-me-your-work/SKILL.md`): keep a reviewable TSV decision log during long or unattended runs.

??? info "Writing & Clarity (6 skills)"
    - **`bro`** (`skills/bro/SKILL.md`): restate the last message in plain human language with no jargon.
    - **`in-your-own-words`** (`skills/in-your-own-words/SKILL.md`): have the agent restate your goal and problem in its own words before starting.
    - **`reframe`** (`skills/reframe/SKILL.md`): borrow expert terminology from neighboring fields and rewrite your problem description.
    - **`sharpen`** (`skills/sharpen/SKILL.md`): deepen a prompt's rigor before sending it for execution (returns the prompt without running the task).
    - **`technical-writing`** (`skills/technical-writing/SKILL.md`): write or review docs, RFCs, READMEs, PR descriptions, or commit messages.
    - **`unslop`** (`skills/unslop/SKILL.md`): strip AI writing tells from any prose.

??? info "Git & PR (6 skills)"
    - **`babysit`** (`skills/babysit/SKILL.md`): after opening a PR, fix failing CI, handle straightforward comments, and reach merge-ready state.
    - **`fix-ci`** (`skills/fix-ci/SKILL.md`): inspect logs and apply targeted fixes when PR checks fail.
    - **`fix-merge-conflicts`** (`skills/fix-merge-conflicts/SKILL.md`): resolve merge conflicts non-interactively and revalidate build and tests.
    - **`get-pr-comments`** (`skills/get-pr-comments/SKILL.md`): fetch and summarize review comments on the active PR.
    - **`make-pr-easy-to-review`** (`skills/make-pr-easy-to-review/SKILL.md`): clean noisy commit history, improve PR descriptions, and add reviewer guidance.
    - **`what-did-i-get-done`** (`skills/what-did-i-get-done/SKILL.md`): summarize authored commits over a chosen time period.

??? info "Learning & Meta (5 skills)"
    - **`automate-me`** (`skills/automate-me/SKILL.md`): turn your working preferences into a personal `-mode` skill.
    - **`correct`** (`skills/correct/SKILL.md`): lock out repeated agent mistakes via architecture, types, lint, or tests.
    - **`poteto-help`** (`skills/poteto-help/SKILL.md`): pstack setup help, picking a skill or playbook, or fixing a drifted run.
    - **`reflect`** (`skills/reflect/SKILL.md`): after a session, turn transcript lessons into concrete edits on existing skills.
    - **`setup-pstack`** (`skills/setup-pstack/SKILL.md`): configure per-role models, default effort, or toggle the `SessionStart` hook.

??? info "24 passive Principles (`skills/principle-*/SKILL.md`)"
    - **`principle-attack-the-premise`**: when two or more fixes sharing one premise fail the same gate; write and test the premise directly.
    - **`principle-boundary-discipline`**: concentrate guards and validation at boundaries and keep core logic pure.
    - **`principle-build-the-lever`**: on non-trivial work; build the script or tool that performs or proves the work instead of doing it by hand.
    - **`principle-encode-lessons-in-structure`**: when repeating the same instruction; encode it as a lint, check, or script.
    - **`principle-exhaust-the-design-space`**: for novel UI or architectural decisions; build 2-3 competing prototypes and compare before committing.
    - **`principle-experience-first`**: on UX or scope tradeoffs; prefer user delight and fewer polished features over convenience.
    - **`principle-explain-the-number`**: before trusting or reporting a measured number; find its limiter and rule out measurement artifacts.
    - **`principle-fix-root-causes`**: when debugging; trace to the first place the system went wrong rather than guarding symptoms.
    - **`principle-foundational-thinking`**: before writing logic; settle core data structures and shared state first.
    - **`principle-guard-the-context-window`**: when context fills up; route bulk reads and outputs to subagents.
    - **`principle-laziness-protocol`**: when refactoring or tempted to add layers; bias toward deletion and the smallest fix.
    - **`principle-make-operations-idempotent`**: for commands or loops amid crashes and retries; converge to the same end state.
    - **`principle-migrate-callers-then-delete-legacy-apis`**: when changing an internal API; migrate all callers and delete the old API in one wave.
    - **`principle-minimize-reader-load`**: when code is hard to trace; collapse single-caller wrappers and shrink mutable scope.
    - **`principle-model-the-domain`**: when logic branches heavily or repeats shape assumptions; encode it in a state machine, table, or typed model.
    - **`principle-never-block-on-the-human`**: when tempted to ask confirmation on reversible work; proceed and report the result.
    - **`principle-outcome-oriented-execution`**: in phased rewrites; converge on the target architecture instead of keeping throwaway compatibility layers.
    - **`principle-prove-it-works`**: before declaring done; verify against the real artifact rather than a proxy or green compile.
    - **`principle-redesign-from-first-principles`**: when integrating a new requirement; redesign as if it were foundational from day one.
    - **`principle-separate-before-serializing-shared-state`**: when concurrent actors may write the same file, branch, or key; eliminate sharing first.
    - **`principle-sequence-verifiable-units`**: for multi-step sweeps or stacked PRs; break into verifiable units checked one by one.
    - **`principle-subtract-before-you-add`**: before adding or refactoring; remove dead code and redundant validators first.
    - **`principle-test-behavior-not-implementation`**: when writing or keeping tests; assert observable behavior, not internals.
    - **`principle-type-system-discipline`**: when designing types or signatures; make illegal states unrepresentable and parse at boundaries.

## How does this repo wire pstack to Bank, Orca, and `/lead`?

This repository overrides default pstack steps with two extension playbooks in `prompts/pstack/` to integrate with the memory bank and Orca dispatch.
See [Orchestration](orchestration.md) for Orca mechanics, presets, CLI flags, account switching, and worker lifecycle.

### Two extension layers: `bank.md` and `orca.md`

- **`prompts/pstack/bank.md`** extends **7** playbooks (`feature`, `bug-fix`, `refactoring`, `opening-a-pr`, `shipping`, `pause-safely`, `session-pickup`) to place worktrees at `.worktrees/<branch>`, update backlog/session logs, and enforce repo PR rules.
- **`prompts/pstack/orca.md`** extends **5** playbooks (`feature`, `bug-fix`, `refactoring`, `perf-issue`, `investigation`) to route cross-CLI roles to Orca workers and handle `agy` quota switching.

??? info "Specific overrides in `bank.md` and `orca.md`"
    **`prompts/pstack/bank.md`**:

    - Places worktrees at `.worktrees/<branch>` off `origin/<default-branch>` instead of `isolation: "worktree"`.
    - Replaces rebasing pushed branches with liberal commits and merging `origin/<default-branch>` before opening a PR.
    - Enforces backlog status updates (`prompts/protocol/kanban.md`), session logs (`prompts/protocol/log.md`), an `## Asked vs delivered` table in PR bodies, and one-PR-per-approval merges (removing the worktree after merge).
    - Stores handoffs in the session log's `Handoff:` section instead of pstack's resume checkpoint directory.

    **`prompts/pstack/orca.md`**:

    - Keeps bundled in-session subagent steps when the target CLI matches the session CLI, and swaps them for `orca orchestration worker-start` when a bot or your request selects another CLI per `prompts/protocol/dispatch.md` (`Presets`).
    - Routes `investigation` code tracing as `researcher` (`prompts/agents/researcher.md`, model `judgment and prose`).
    - Applies per-CLI model and effort flags, `agy` quota switching, and `worker.startOptions.launch.effective` attribution per `prompts/pstack/orca.md` and `prompts/pstack/models.md` (detailed in [Orchestration](orchestration.md)).

### Presets and one CLI per ticket (`prompts/protocol/dispatch.md`)

One CLI runs a ticket: `lead` and its in-session subagents stay on the lead's CLI.
`Presets` picks the CLI only when a bot launches a `lead` or hires a `researcher`, or when you explicitly name a CLI or model.
See [Orchestration](orchestration.md) for the preset table (`cheap` default, `company`, `claude-only`) and `prompts/pstack/models.md` for concrete model names.

```mermaid
flowchart TD
    Role["Step choosing a CLI"]:::playbook --> U{"User named a CLI<br/>or model?"}
    U -->|"Yes"| PickU["Use user-named CLI / model"]:::mode
    U -->|"No"| B{"Bot launching lead /<br/>hiring researcher?"}
    B -->|"Yes"| Pre["Pick Presets column"]:::mode
    B -->|"No (inside ticket)"| Cur["Stay on lead's CLI<br/>(in-session subagent)"]:::mode
    PickU --> R{"Same CLI as<br/>current session?"}
    Pre --> R
    Cur --> R
    R -->|"Same"| Sub["In-session subagent"]:::skill
    R -->|"Different"| Orca["Orca worker<br/>(orca orchestration worker-start)"]:::agent
```

### Worked example: `/lead` driving a backlog item via pstack + Bank

=== "1. Worktree setup & reading the item"

    `/lead <item-id> [preset]` (`prompts/commands/lead/SKILL.md`) loads `poteto-mode`, `prompts/pstack/bank.md`, `prompts/protocol/dispatch.md`, and `prompts/pstack/models.md`, then reads the item via `bank backlog show <id>` (plus any `Plan:` and the `Handoff:` section from the newest `HANDOFF: <log>` comment on the ticket).
    When owner-invoked, the lead runs `git fetch`, creates `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>`, and runs `bank backlog claim`; when coordinator-spawned, the worktree and claim already exist.

=== "2. Hiring `implementer` in-session"

    The lead never edits item code, tests, or repo docs itself and starts no child Orca workers: every `implementer` (and `researcher` when needed) is hired as an in-session subagent sharing `.worktrees/<id>` (no `isolation`).
    Each subagent prompt starts with `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.`, using the matching role model from `prompts/pstack/models.md` on this session's CLI; the implementer commits on the branch before the lead runs verification.

=== "3. Independent review & escalation"

    The lead runs the applicable tests and CI gates itself on the `implementer`'s head, then hires an independent in-session `reviewer` subagent (`prompts/agents/reviewer.md`) on the resolved commit SHA range `<base-sha>..<head-sha>` (preserving `VERDICT:` and `REVIEWED:`).
    If review fails twice, `/lead` re-runs the `implementer` subagent using the `escalation` row of `prompts/pstack/models.md`; if a blocking finding still survives, it stops and reports blocked to the coordinator.

=== "4. Final-head checks & PR delivery"

    `no-comments` and `/thermos` also run as in-session subagents in the lead session.
    Before opening the PR, `/lead` runs `git fetch` and merges `origin/<default-branch>` (never rebasing), runs the full check suite, gets an independent `reviewer` `APPROVE` on that exact final head, then opens the PR with `## Asked vs delivered`, ticks finished Todo lines, writes the session log, and sends `worker_done` (or reports directly to you); it never merges.

### `poteto-mode` vs `/lead`: who runs what

Per `prompts/commands/lead/SKILL.md`, `/lead` combines `poteto-mode` with `prompts/pstack/bank.md`, `prompts/protocol/dispatch.md`, and `prompts/pstack/models.md` (it does not load `prompts/pstack/orca.md` and starts no child Orca workers): it binds the session to one backlog item, hires every role as an in-session subagent on the session's CLI, and reports to the coordinator (`ask`, `worker_done`, or directly to you).

| Playbook step | `poteto-mode` alone | Under `/lead` (default `cheap`) |
|---|---|---|
| Code-writing (`feature`, `refactoring` vs `bug-fix`, `perf-issue`) | In-session subagent on current CLI's task row | In-session `implementer` subagent on the lead's CLI (model from the `feature, refactoring`, `bug-fix`, or `perf-issue` row of `prompts/pstack/models.md`), sharing `.worktrees/<id>` |
| Review | In-session independent subagent | Independent in-session `reviewer` subagent on the lead's CLI (model from the `reviewer` row of `prompts/pstack/models.md`) with `prompts/agents/reviewer.md` and SHA range `<base-sha>..<head-sha>` |
| 2 failed reviews → escalation | Repo-only rule; standalone `poteto-mode` uses `strongest judgment` only if user-named for the task or two `xhigh` runs of the same brief on the role model failed their check | Re-runs an in-session `implementer` subagent using the `escalation` row of `prompts/pstack/models.md`; if a blocking finding still survives, reports blocked to the coordinator |
| `no-comments`, `/thermos` | In-session subagents | In-session subagents in the lead session |
| `investigation` (code trace) | In-session subagent on current CLI | In-session `researcher` subagent on the lead's CLI (`prompts/agents/researcher.md`, model from `prompts/pstack/models.md`) |
| `arena` | In-session `arena` subagents | In-session `arena` subagents on the lead's CLI |
| Mechanical follow-ups (e.g. rerun checks or review fixes) | Handled in-session or via subagent | Lead runs checks itself; for code/test edits, hires a fresh in-session `implementer` subagent (commits on top, never amends) |
| `opening-a-pr` / `shipping` | Commit, rebase (or merge under `bank.md`), open PR, land when approved | Lead merges `origin/<default-branch>` (no rebase), runs full checks and gets `APPROVE` on the final head, opens PR, ticks Todo, logs session, sends `worker_done` (or reports to you); never merges |

### Repo roles vs pstack agents (`prompts/agents/`)

| Repo role (`prompts/agents/`) | Type | pstack agent / step it serves |
|---|---|---|
| `implementer` | Core role | Coding delegate steps in `feature`, `bug-fix`, `refactoring`, `perf-issue`, and `escalation` retries |
| `reviewer` | Core role | Independent diff/artifact review before `worker_done` or PR (`APPROVE` / `CHANGES` / `REJECT`) |
| `researcher` | Core role | `investigation` ("Trace the code the question is about.") |
| `thinker` | Core role | Registered role and `Presets` column; no current pstack step routes to it |
| `dumbee` | Core role | Answers one trivial lookup (named file, grep, listing, or short output) straight from the source |
| `poteto-agent` | Thin spec | Points to `pstack:poteto-agent` (`agents/poteto-agent.md`) for `/poteto-mode` coding/helper delegates |
| `comment-sicko` | Thin spec | Points to `pstack:comment-sicko` (`agents/comment-sicko.md`) for `no-comments` |
| `thermo-nuclear-reviewer` | Thin spec | Points to `pstack:thermo-nuclear-review-subagent` and `pstack:thermo-nuclear-code-quality-review-subagent` for `/thermos` |

### When to use `/dispatcher` vs `/lead`

See [Orchestration](orchestration.md) for full definitions of Brainstormer (`prompts/commands/brainstormer/SKILL.md`), Dispatcher (`prompts/commands/dispatcher/SKILL.md`), and Lead (`prompts/commands/lead/SKILL.md`).
In a bank project, `autopilot-full` is not extended by `bank.md` or `orca.md` and runs unpatched, so multi-item work runs through `/dispatcher`.

<div class="grid cards" markdown>

-   :material-hubspot:{ .lg } **`/dispatcher`**

    ---

    Long-lived project coordinator that receives items from you or `/brainstormer`, spawns one Orca `/lead` per item, updates kanban lanes (`--by dispatcher`), and batches merge-ready PRs for your approval.
    Use when managing a project queue or handing off from `/brainstormer`.

-   :material-account-tie:{ .lg } **`/lead <id>` directly**

    ---

    Runs one backlog item end to end in `.worktrees/<id>` and reports directly to you with no dispatcher.
    Use for a single hard item you want to monitor yourself.

</div>

!!! tip "Passing autonomy overrides into `/lead`"
    Because `/lead` (`prompts/commands/lead/SKILL.md`) invokes `poteto-mode` and honors `skills/poteto-mode/SKILL.md` session overrides, you can run:
    `/lead <item-id> — run until done, be fully autonomous`

## Glossary

Playbook
:   A step-by-step checklist for a task type in `skills/poteto-mode/playbooks/*.md`; has no slash command and is matched by `/poteto-mode`.

Active skill
:   A standalone capability in `skills/*/SKILL.md` (`user-invocable` default `true`) invoked by the model or via `/<skill-name>`.

Principle
:   A single-rule leaf (`skills/principle-*/SKILL.md`, `user-invocable: false`) read automatically by `poteto-mode` or a playbook when its trigger matches.

Non-negotiables
:   Mandatory steps in `skills/poteto-mode/SKILL.md` enforced on every code or doc playbook (`/deslop`, `no-comments`, `unslop`, `technical-writing`).

Autonomy override
:   Session phrases (`"Don't stop"`, `"going to bed"`, `"run until done"`, `"be fully autonomous"`) that let the agent proceed through reversible steps without stopping to ask.

Presets
:   Table in `prompts/protocol/dispatch.md` that chooses the CLI when a bot launches a `lead` or hires a `researcher`; inside a ticket, `lead` and its subagents stay on the lead's CLI.

Escalation
:   Fallback model tier (`prompts/pstack/models.md`) used when an `implementer` under `/lead` fails review twice.
