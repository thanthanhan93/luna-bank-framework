# Framework Commands and Skills

!!! abstract "10-second summary"
    The framework ships **11 slash commands** in `prompts/commands/` (invoked directly by the user for roles or periodic workflows) and **6 framework skills** in `prompts/skills/` (for bank audits, prompt evaluation, project docs standards, and web search).
    `bank setup` symlinks all of them into each CLI's skills/commands directory; project-learned skills live separately in `<bank>/skills/`.
    Authoritative sources: `prompts/commands/*/SKILL.md` and `prompts/skills/**/SKILL.md`.

## Slash commands (`prompts/commands/`)

Each folder under `prompts/commands/` is a command invoked via `/<name>` in a session:

| Command | Purpose |
|---|---|
| `/brainstormer` | Make this session the project's brainstormer: clarify goals; when needed research, analyze, propose and call agents for review; write backlog items and hand off to the dispatcher; never implement. |
| `/changelog` | Update `CHANGELOG.md` (and the `README.md` Features table if present) from commits merged to `main`. |
| `/curate` | Curate session logs into knowledge notes, rules, or skills in the bank; runs only when explicitly invoked. |
| `/define-concept` | Define a concept by necessary and sufficient conditions and place it in a MECE taxonomy with its neighbors. |
| `/dispatcher` | Make this session the project's dispatcher: take tasks, dispatch leads via Orca, and report state; never edit task code. |
| `/handoff` | Write a `Handoff:` section in the session log for all touched backlog items and generate a starter prompt for the next session. |
| `/lead` | Run one backlog item end to end: dispatch implementer and reviewer units, inspect diffs, and open the PR (never merges). |
| `/log` | Write or update the current session log in `work/<project>/log/` in the bank immediately. |
| `/map` | Write or refresh `docs/map.md` (the project map for agents); runs only on `/map`. |
| `/overview` | Write or rewrite a project's pointer overview note in the memory bank; runs only on `/overview`. |
| `/shot` | Read the screenshot currently on the clipboard (copy a region with `Cmd+Ctrl+Shift+4` first). |

## Framework skills (`prompts/skills/`)

Skills under `prompts/skills/` ship with the framework for auditing, evaluation, and shared utilities:

| Skill | Group | Purpose |
|---|---|---|
| `audit-knowledge` | `audit` | Audit knowledge note quality (write side) and `search`/INDEX retrieval (read side) over two adjacent time windows. |
| `clean-rules` | `audit` | Sweep, deduplicate, compress, or compare `rules/<scope>/` and `skills/<scope>/` against framework prompts. |
| `session-analysis` | `audit` | Measure per-agent cost, context usage, and waste from session transcripts and explain flagged agents. |
| `evaluate-prompt-change` | `evaluation` | Select evaluation methods, run Static checks, and propose model checks when editing prompts, skills, commands, agents, or hook outputs. |
| `9router-web-tool` | `utility` | Unified web search and URL fetch via 9Router (dispatches to `9router-web-search` and `9router-web-fetch`). |
| `project-standard` | `utility` | Standards for writing or editing project `goal`, `spec`, `ADR`, `map`, or `measures` documents. |

!!! tip "Distinction from `pstack` and bank skills"
    - Playbooks, skills, and principles from the `pstack` plugin are documented on the [pstack](pstack.md) page.
    - Project-specific skills created by you or `/curate` live in the bank (`<bank>/skills/<project>/` or `skills/global/`), not in `prompts/skills/`.
