---
hide:
  - navigation
  - toc
---

# Luna Bank Framework

Shared memory for agents on Claude Code, opencode, and agy: each session leaves lessons behind, and the next session receives only what it needs.
New here? Start at [Setup](setup.md).

## How the system runs

A four-stage loop; each stage has its own page.

```mermaid
flowchart LR
  S["Work session<br/>agent + hook"]:::cli --> L["Logs and stubs<br/>work/&lt;project&gt;/log"]:::store
  L --> C["Curate<br/>logs into rules and skills"]:::feature
  C --> K["Rules, skills<br/>(sessions write knowledge)"]:::knowledge
  K -->|"context at session start"| S
```

<div class="lb-overview" markdown>
:material-map-outline:{ .lg } **System overview** · 10 interactive HTML diagrams: component map, session lifecycle, adapter parity, curate, guard engine...
[View Overview :octicons-arrow-right-24:](overview.md){ .md-button }
</div>

## Follow what you need

### Getting Started

<div class="grid cards lb-cards" markdown>

-   :material-cog-outline:{ .lg } **Setup**

    ---

    Run `bank setup`, link skills/commands/hooks into Claude Code, opencode, and agy, and uninstall cleanly.

    [:octicons-arrow-right-24: Setup](setup.md)

-   :material-database-outline:{ .lg } **Memory Bank**

    ---

    Five layers (`knowledge/`, `work/`, `rules/`, `skills/`, `guards/`) in a dedicated git repository.

    [:octicons-arrow-right-24: Memory Bank](memory-bank.md)

-   :material-book-open-page-variant-outline:{ .lg } **Wiki**

    ---

    Personal knowledge base in the Karpathy LLM Wiki pattern at `~/bank/wiki`, separate from the five bank layers.

    [:octicons-arrow-right-24: Wiki](wiki.md)

-   :material-monitor-dashboard:{ .lg } **Bank UI**

    ---

    Local web interface `bank ui`: dashboard, search, Kanban, Guards, trash, and serving `/guide/` plus `/overview/`.

    [:octicons-arrow-right-24: Bank UI](ui.md)

-   :material-map-outline:{ .lg } **Overview**

    ---

    10 interactive HTML diagrams mapping the system from components and session lifecycle to code structure.

    [:octicons-arrow-right-24: Overview](overview.md)

-   :material-slash-forward-box:{ .lg } **Commands and Skills**

    ---

    Catalog of framework slash commands and skills with what each one does.

    [:octicons-arrow-right-24: Commands and Skills](commands-skills.md)

</div>

### Memory

<div class="grid cards lb-cards" markdown>

-   :material-magnify:{ .lg } **Search**

    ---

    Search knowledge notes by keyword (FTS) and semantics; falls back to `fts-only` when embeddings fail.

    [:octicons-arrow-right-24: Search](search.md)

-   :material-recycle:{ .lg } **Curate**

    ---

    Turn session logs into rules and skills; curate writes no notes (sessions write them when they verify a fact). `curate-bg` runs automatically after `8` settled logs.

    [:octicons-arrow-right-24: Curate](curate.md)

-   :material-chart-line:{ .lg } **Audit**

    ---

    72 measures from `audit/history.jsonl`, compared against thresholds you approve before reading numbers.

    [:octicons-arrow-right-24: Audit](audit.md)

</div>

### Session Automation

<div class="grid cards lb-cards" markdown>

-   :material-hook:{ .lg } **Hooks**

    ---

    Load context at session start, write stubs at exit, run git hooks, and compare CLI parity.

    [:octicons-arrow-right-24: Hooks](hooks.md)

-   :material-shield-check-outline:{ .lg } **Guards**

    ---

    Block (`block`) or inject guidance (`inject`) at the right session moment; fail open on errors.

    [:octicons-arrow-right-24: Guards](guards.md)

</div>

### Work and Orchestration

<div class="grid cards lb-cards" markdown>

-   :material-view-column-outline:{ .lg } **Backlog**

    ---

    Track work spanning multiple sessions across explicit status lanes on Kanban.

    [:octicons-arrow-right-24: Backlog](backlog.md)

-   :material-account-group-outline:{ .lg } **Orchestration**

    ---

    Dispatch work to agents via Orca, each in its own worktree, with async mail and independent review.

    [:octicons-arrow-right-24: Orchestration](orchestration.md)

-   :material-layers-triple-outline:{ .lg } **pstack**

    ---

    Workflow plugin with 22 playbooks, 44 active skills, 24 passive principles, and 4 specialized agents.

    [:octicons-arrow-right-24: pstack](pstack.md)

</div>

### Quality

<div class="grid cards lb-cards" markdown>

-   :material-check-decagram-outline:{ .lg } **Verification**

    ---

    Three verification tiers — static, dynamic, and formal (TLA+) — from file structure to runtime behavior.

    [:octicons-arrow-right-24: Verification](verification.md)

-   :material-graph-outline:{ .lg } **Code Architecture**

    ---

    One-way layers in `bin/` (`cmd`, `feature`, `entity`, `infra`, `source`) enforced by structure tests.

    [:octicons-arrow-right-24: Code Architecture](architecture.md)

</div>

## First three commands

=== "1. Setup"

    ```bash
    node bin/bank.mjs setup
    ```

    Link skills, commands, and hooks into CLIs and create the `bank` command.

=== "2. Check"

    ```bash
    bank check
    ```

    Report bank structure issues and the context size the next session will load.

=== "3. Open UI"

    ```bash
    bank ui
    ```

    Dashboard, Kanban, Guards, `/overview/`, and this guide at `/guide/`.
