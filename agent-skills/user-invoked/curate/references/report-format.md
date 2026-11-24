# Curate step 3 formats

Reached from SKILL.md step 3 (report changes, approve rules and skills); read on entering that step. Two formats: the report block and the draft rendering (rules and skills).

## Writer manifest

`<run dir>/write/manifest.json` schema and writer skip reasons are owned by `agents/curate-writer.md` (code schema: `bin/feature/curate/schema.mjs`); draft skip values in `draft/drafts.json` are owned by `agents/curate-drafter.md`. `bank curate apply --run <id> --show` prints the manifest as the `MANIFEST` block (`note` and `ungrepped` are omitted; `skipped_before` prints as `skipped-before=<date> <reason>`).

## Report block

One block, in the user's language, of every bank change of the run, in this layout (headings UPPERCASE, `___` between sections, tree lines `├─`/`└─`):

````text
📚 KNOWLEDGE
**<scope>/**
├─ [+] <slug>
│    <summary, one line, ≤8 words>
│    src: <log>
└─ [~] <slug>
     <summary, one line, ≤8 words>
     src: <log>
✂️ SKIPPED
├─ thin: 2
└─ pointer: 1
___
🗑️ DROPS: <n>
````

- KNOWLEDGE groups notes under a bold `**<scope>/**` heading, one group per scope (e.g. `**global/**`); each note is 3 lines: `[mark] slug`, the summary compressed to ≤8 words in the user's language, indented 4 spaces under the tree connector, then `src:`. An entry with `skipped_before` gains an optional 4th line `Skipped before <date>: <reason>` (mirroring `Declined before` in Rule drafts); omit it when the entry has none.
- Marks: `[+]` new, `[~]` updated. Lines come from the `MANIFEST` block of `bank curate apply --run <id> --show` (one line per entry: `<target>  <status>  claims=<ids>  <summary>`, two-space separators, plus `  reason=<reason>` on skips and `  skipped-before=<date> <reason>` on entries with `skipped_before`); `src:` names the source logs of the entry's `claims` (strip each id's `:<line>:<k>`, then shorten to the title part: drop the date prefix and `.md`, comma-separate several: `src: 1900-curate-split-modules, 1758-mixup-rescue`).
- Skips render as one `✂️ SKIPPED` group under KNOWLEDGE, one `<reason>: <n>` count line per reason (`n` = entries with that `reason` in the `MANIFEST` block; `verify/summary.txt` prints the same counts as `skip <reason>: <n>` lines). A skip has no note file and no per-slug line. Omit the group when there are none (never print "none").
- Every `warn:` line `bank curate verify` printed (e.g. `warn: skill edit <target> removes <n> of <m> lines`) is shown to the user verbatim above the report block; verify exits 0 on a warn, so it is easy to drop.
- A `warn: dropped <target>: <error>` line is a writer note or draft verify removed for an error left after the role's retry; its source logs stay in `log/` for a later run.
- DROPS = count of `validate/drops.json` (claims dropped at extract: `unknown-project:<scope>` when the scope's folders are absent). Their text lives only in `validate/drops.json` and the run's files, not in the commit body; the user may record a dropped claim by hand from its source log. Each `unknown-project` drop also arrives as a `warn: dropped unknown-project:<scope> ...` line, shown with the other `warn:` lines.
- There is no backlog section: curate writes no backlog items. An empty section says "none". Show the block even when there are no drafts.

## Rule drafts

Rule and skill drafts share this flow; skill drafts differ only as listed under Skill drafts. Rendered from the `bank curate apply --run <id> --show` output and `<run dir>/draft/drafts.json`; read nothing else for this.

- Input (`--show` output), in order: the `DRAFTS <n>` line (the draft count; `DRAFTS 0` means no drafts), the `MANIFEST` block (notes; staged in the run, written to the bank by apply unless vetoed; rendered in the Report block, not here), then optional `SKIPPED <n>` lines (`- <skip> <target>: <reason> (src: <log file or ->)` each followed by a `decline-hint: <hint>` line), then per draft: number, `NEW|EDIT|move`, target, for a skill draft a `description:` line, `quote:`, `src: <log file>`, optional `declined-before: <date> run=<run> src=<src> summary=<summary>`, raw `git diff --no-index`, and a trailing `decline-hint: <hint>`. `---` separates the blocks.
- `decline-hint:` is display-only: the covering rule/protocol/skill path or near-skip rationale the drafter weighed. Use it to frame the ask, never as a decision.
- Map `NEW`→`[+] new`, `EDIT`→`[~] edit`, `move`→`[>] move` in the heading.
- Skipped block first (when `--show` has `SKIPPED <n>`):
  - Heading `SKIPPED (not asked) - <n>`
  - One bullet per skip: `- <skip> \`<target>\`: <reason> (src: <src>)`
  - View-only, never truncated, no y/n; omitted when none (never print "none").
- Then LESSONS (batched per `SKILL.md` step 3), rule drafts first, then skill drafts, never interleaved:
  - Heading `💡 LESSONS - batch <b> (drafts <from>-<to> / <n>)` then `===` once above the batch's drafts.
  - Group line `RULES` on its own line above the batch's rule drafts and `SKILLS` above its skill drafts; each type gets its group line even when alone in the batch.
  - `[i/n]` numbering is run-wide across all non-skip drafts; items separated by `---`, rendered as Markdown (not wrapped in one code block).
- When the draft has `declined_before` (`declined-before:` line in `--show`), right under `*Source: <src from --show>, <quote>*`:
  - Render `Declined before <date> (run <run>): <summary>. Earlier source: <src>`
  - `Recommend` is chosen by the agent from the quote and diff, as for any draft; the one-line reason may cite the earlier decline.
- **Decline reasons**: decline flow and `--decline-reasons` live in `SKILL.md` step 3; declined drafts land in the commit body as `declined <target>: <reason>`.
- **Skill drafts**: a draft whose target is `skills/<scope>/<name>/SKILL.md` renders with the same columns as a rule draft (`[i/n]`, mark, target, `+<added> -<removed>`, What happened, Source, Recommend, diff) plus its `description` (the `description:` line of `--show`) on its own line right under the heading counts. They sit in the same LESSONS batches under the `SKILLS` group line, with run-wide numbering and the `SKILL.md` step 3 approval flow; the diff of an EDIT is the whole new body against the existing one (`--show` prints it), so say in What happened when most lines were removed.
- **Note veto**: the user may retract a written note from the `MANIFEST` block: `bank curate apply --run <id> --veto-notes <target,...>`. Only `new`/`updated` entries are vetoable; a note changed after run start for another reason blocks the veto. `new` → the note file is removed, `updated` → restored to the run's start commit. No y/n rendering; vetoed notes show up in the commit body as `vetoed <target>: <status>`.

Template per draft:
````markdown
### [<i>/<n>] <[+] new|[~] edit|[>] move> `rules/<scope>/<slug>.md` | `skills/<scope>/<name>/SKILL.md`
`+<added> -<removed>`
*Description: <description from --show>*  <!-- skill drafts only -->

**What happened:** <1-2 lines in the user's language, written from summary, quote and diff>
*Source: <src from --show>, <quote>*
Declined before <date> (run <run>): <summary>. Earlier source: <src>  <!-- optional: only when declined_before -->

➡️ **Recommend: <y|n|e>** <one line: why, from the quote and diff>

```diff
<diff from --show; NEW: whole file, every line prefixed `+` so the diff block colours it>
```

> **y** write · **n** skip (give your reason) · **e** edit text
````
- `+<added> -<removed>` are the counts of `+` and `-` lines in the diff body, excluding the `+++` and `---` file header lines.
- The quote already starts with its origin (`user <date> "..."`): do not prefix `user` again.
