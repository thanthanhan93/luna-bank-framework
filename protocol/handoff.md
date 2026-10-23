# Handoff doc format

- Path `work/<project>/handoff/<branch>.md`; branch = `git branch --show-current`, slashes become subdirs, detached HEAD is `HEAD`. Overwrite it on each handoff.
- Holds what a fresh agent needs to continue that the backlog Todo does not: state, decisions, gotchas, and a "Suggested skills" section naming the skills to call with the Skill tool.
- Reference specs, plans, ADRs, issues, commits and diffs by path or URL; copy none of them. The Todo stays in the backlog item.
- Redact secrets and personal data (API keys, passwords, PII).
- The claimed backlog item gets the line `Handoff: work/<project>/handoff/<branch>.md`; `backlog done` removes the doc.
