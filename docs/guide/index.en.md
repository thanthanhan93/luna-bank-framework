# Luna Bank Framework: behavior guide

The guide helps you understand how the system behaves without reading code or spec.
Each page opens with a quick look, then goes deeper into the behavior branches when you need them.
Spec and protocol remain the source of official definitions; each page names its own sources.

## Pick a page by question

### Getting Started

| You want to know | Page |
|---|---|
| What does the bank store, and where? | [Memory Bank](memory-bank.md) |

### Memory

| You want to know | Page |
|---|---|
| How do I find information in the bank, and what if the search fails? | [Search](search.md) |
| How is the log turned into knowledge? | [Curate](curate.md) |
| How does the system measure itself? | [Audit](audit.md) |

### Session Automation

| You want to know | Page |
|---|---|
| What does the agent receive at session start, and what do hooks do? | [Hooks](hooks.md) |
| Which behaviors are checked automatically? | [Guards](guards.md) |

### Work and Orchestration

| You want to know | Page |
|---|---|
| What is waiting on work, and how does the Kanban work? | [Backlog](backlog.md) |
| How is work handed to other agents, and what do I wait for? | [Orchestration](orchestration.md) |
| What playbooks, skills, and principles does pstack have, and how does it run with lead/dispatcher? | [pstack](pstack.md) |

### Quality

| You want to know | Page |
|---|---|
| How does the system verify code, behavior, and prompts? | [Verification](verification.md) |
| How is code under `bin/` organized into layers, and where do new commands go? | [Code Architecture](architecture.md) |

Each topic has a tab in the header bar.
When adding a page, add a row to this table and a line in `mkdocs.yml`.
