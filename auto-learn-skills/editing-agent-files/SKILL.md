---
name: editing-agent-files
description: Rules for editing skills, agent prompts, protocol and glossary files. Use when editing a skill, an agent prompt, a protocol file (protocol.md, knowledge.md, log.md, glossary.md) or a glossary.
---

Merged from the bank's writing-for-agents cluster rules (cluster-merge pass, ADR 0037); temporary standalone skill - fold into `writing-for-agents` or a repo skill later if it earns it.

- Read the whole file (and the files the same reader loads) before adding anything: skip points already there; resolve conflicts with existing lines instead of appending over them.
- An instruction needed only at one moment lives in the skill invoked then, never in an always-loaded rule or `CLAUDE.md`; scope a trigger narrowly (an always-loaded trigger on "a command fails" over-fires on expected non-zero exits).
- In skill and agent prompts, call tools by short name (`jq`, `grep`): no absolute paths, no shell explanations.
- Reason in tiers S/M/L only; the concrete model per tier is the user's router budget choice, never named in the document.
- State only what the agent acts on (outputs to show, when to halt); script internals belong in the spec/map; put a behaviour warning where the agent reads it (tool error output), not in a file that duplicates the protocol.
- Never restate that rules are injected at session start; a scope line names only its own boundary.
- Restructuring a file for stable anchors restructures the whole file in its original layering, not only the terms a plan names.
