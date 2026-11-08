# Curate step 3 formats

Reached from SKILL.md step 3 (report changes, approve rules and skills); read on entering that step. Two formats: the report block and the draft rendering (rules and skills).

## Writer manifest

The writer wrote one entry per fact group into `<run dir>/writer/manifest.json`; `bank curate apply --run <id> --show` prints it as the `MANIFEST` block and verify checks the schema. Entry: `{target, status: new|updated|skip, claims: [<claim id>], summary, reason?, note?, ungrepped?, skipped_before?}`:

- `target`: `<scope>/<slug>`, the note is `knowledge/<target>.md`.
- `status`: `new` (note created), `updated` (note edited) or `skip` (nothing written).
- `claims`: non-empty array of the group's claim ids (`<log>:<line>:<k>`).
- `summary`: one line, at most 80 chars, mirrored into the note frontmatter.
- `reason` (skip only): one of `in-repo` (the repo's own docs already hold the fact), `dup-note` (an existing note says it), `thin` (too thin to be a note), `pointer` (a pointer, not an explaining fact), `unstable` (a state snapshot, not durable), `procedure` (a procedure is a skill, not a note), `user-ordered` (a user order in the claim's `(bank: <target>)` line already decides it).
- Drafts (rule and skill groups) carry their own skip values in `drafts.json`: `no-evidence` (evidence missing), `covered` (a rule, protocol heading or skill already holds it; reason names the path), `not-rule` (fails a rule condition, and no skill moment fits), `user-ordered`.
- `note`: optional free text from the writer; not printed by `--show`.
- `ungrepped`: optional boolean, true when a claim of the group could not be placed by the repo-grep pre-step; not printed by `--show`.
- `skipped_before`: optional object `{date, reason}` on any status; the group's topic matched a skip line in the writer's `decisions=` slice (date + reason from that line), and the writer weighed it. Printed by `--show` as `skipped-before=<date> <reason>`.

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
- Skips render as one `✂️ SKIPPED` group under KNOWLEDGE, one `<reason>: <n>` count line per reason (`n` = entries with that `reason` in the `MANIFEST` block; `summary.txt` prints the same counts as `skip <reason>: <n>` lines). A skip has no note file and no per-slug line. Omit the group when there are none (never print "none").
- Every `warn:` line `bank curate verify` printed (e.g. `warn: skill edit <target> removes <n> of <m> lines`) is shown to the user verbatim above the report block; verify exits 0 on a warn, so it is easy to drop.
- DROPS = count of `drops.json` (claims dropped at extract: `not-durable`, or `unknown-project:<scope>` when the scope's folders are absent). Their text lives only in `drops.json` and the run's files, not in the commit body; the user may record a dropped claim by hand from its source log.
- There is no backlog section: curate writes no backlog items. An empty section says "none". Show the block even when there are no drafts.

## Rule drafts

Rule and skill drafts share this flow; skill drafts differ only as listed under Skill drafts. Rendered from the `bank curate apply --run <id> --show` output and `<run dir>/drafts.json`; read nothing else for this.

- Input (`--show` output), in order: the `DRAFTS <n>` line (the draft count; `DRAFTS 0` means no drafts), the `MANIFEST` block (notes; staged in the run, written to the bank by apply unless vetoed; rendered in the Report block, not here), then optional `SKIPPED <n>` lines (`- <skip> <target>: <reason> (src: <log file or ->)` each followed by a `decline-hint: <hint>` line), then per draft: number, `NEW|EDIT|move`, target, for a skill draft a `description:` line, `quote:`, `src: <log file>`, optional `declined-before: <date> run=<run> src=<src> summary=<summary>`, raw `git diff --no-index`, and a trailing `decline-hint: <hint>`. `---` separates the blocks.
- `decline-hint:` is display-only: the covering rule/protocol/skill path or near-skip rationale the drafter weighed. Use it to frame the ask, never as a decision.
- Map `NEW`→`[+] new`, `EDIT`→`[~] edit`, `move`→`[>] move` in the heading.
- Skipped block first (when `--show` has `SKIPPED <n>`):
  - Heading `SKIPPED (not asked) - <n>`
  - One bullet per skip: `- <skip> \`<target>\`: <reason> (src: <src>)`
  - View-only, never truncated, no y/n; omitted when none (never print "none").
- Then LESSONS in batches of at most 10 drafts per prompt, rule drafts first, then skill drafts, never interleaved:
  - Heading `💡 LESSONS - batch <b> (drafts <from>-<to> / <n>)` then `===` once above the batch's drafts.
  - Group line `RULES` on its own line above the batch's rule drafts and `SKILLS` above its skill drafts; each type gets its group line even when alone in the batch.
  - `[i/n]` numbering is run-wide across all non-skip drafts; items separated by `---`, rendered as Markdown (not wrapped in one code block).
  - Exception, one-sitting review of several runs: render one merged report in this order, numbering drafts globally across runs (oldest run first) instead of per run:
    - Header `Summary: <r> runs, <d> drafts, <k> notes`, then a table `# | project | type | target` (one row per non-skip draft; `type` = `rule` or `skill`; `target` = the path apply writes in the bank).
    - One KNOWLEDGE block grouped by project then scope, headed `(written unless vetoed)`; one `SKIPPED` and one `DROPS` count line summed over runs.
    - One LESSONS block: each draft heading carries the global number and, as a suffix, `(run <id>, local <i>/<n>)`; the agent maps the global number back to (run, local n) for `apply`.
    - Close with the answer format: `<#> y|n|e` per draft (`n` with the user's reason); no ask for knowledge, `veto <note target>` only when the user asks.
- When the draft has `declined_before` (`declined-before:` line in `--show`), right under `*Source: <src from --show>, <quote>*`:
  - Render `Declined before <date> (run <run>): <summary>. Earlier source: <src>`
  - `Recommend` is chosen by the agent from the quote and diff, as for any draft; the one-line reason may cite the earlier decline.
- **Decline reasons**: a draft answered `n` is declined. Apply refuses to run without the user's own reason for every decline: `bank curate apply --run <id> --yes <chosen> --decline-reasons '{"<n>": "<reason>"}'` (`<n>` = the draft's number; exit 1 when a declined draft has none). Capture the reason in the user's words when they answer; the `decline-hint:` line may seed the question but never stands in for their words. Reasons land in `curate/decisions.jsonl` and the commit body (`declined <target>: <reason>`).
- **Skill drafts**: a draft whose target is `skills/<scope>/<name>/SKILL.md` renders with the same columns as a rule draft (`[i/n]`, mark, target, `+<added> -<removed>`, What happened, Source, Recommend, diff) plus its `description` (the `description:` line of `--show`) on its own line right under the heading counts. They sit in the same LESSONS batches under the `SKILLS` group line, with run-wide numbering and the same y/n/e flow, and a decline needs the user's own reason as for rules; the diff of an EDIT is the whole new body against the existing one (`--show` prints it), so say in What happened when most lines were removed.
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
