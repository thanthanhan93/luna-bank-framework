---
name: compressing-prompt-files
description: Compression checks for prompt/config files. Use when compressing a prompt file (CLAUDE.md, AGENTS.md, a skill) or briefing a compression subagent, e.g. with caveman-compress.
---

Merged from the bank rule prompt-compression-preserves-rules (cluster-merge pass, ADR 0037); temporary standalone skill - fold into `caveman-compress` later if it earns it.

- Write skills and agent prompts terse; state each rule once per reader; a reader that does not load the owner file (subagent, on-demand read) gets the rule where it acts.
- Compress by removing duplicate statements, never by dropping rules.
- After a subagent compresses a prompt file: diff against HEAD and verify each rule, example, and exact-value constraint survived.
- Brief compression subagents with rules dropped in earlier passes on sibling files to prevent repeat regressions.
- Compression tools can swap synonyms and alter meaning ("Copies" -> "Moves"): verify the compressed text keeps meaning, not only that rules are present.
