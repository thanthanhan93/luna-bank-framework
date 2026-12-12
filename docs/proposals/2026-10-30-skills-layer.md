# Proposal: learned skills become a bank layer (`skills/`)

- **Status:** accepted 2026-10-31 ("cả 2 ok"); user accepted the direction 2026-10-30 ("đồng ý tạo 1 layers mới bên cạnh rules/knowledges/work"), edit scope ("chỉ sửa skill trong bank, bank chứa auto learning skill") and description limits ("đồng ý, có cảnh báo tổng"); example table amended by [2026-10-31-protocol-by-entity](2026-10-31-protocol-by-entity.md)
- **Date:** 2026-10-30
- **Amends:** [ADR 0037](../adr/0037-layer-membership-definitions.md) skill paragraph (line 28: new skill needs user approval, now also by a session on a user order) and `protocol/glossary.md` "Skill: outside the bank" (learned skills now live in the bank)
- **Backlog:** `auto-learn-skills-home-setup-link-learned-skill-guard-curate`; the /curate route is a separate item (`curate-skill-route-moment-of-use-lessons-reach-skills`), built after this one
- **Reviews:** three critics 2026-10-30 (two opus: reviewer, red-team; one sonnet: implementability); findings applied below

## Problem

ADR 0037 defines a skill and says /curate routes moment-of-use lessons to skills, but no place holds a learned skill.
Three learned skills sit in this repo's `auto-learn-skills/` (editing-agent-files, compressing-prompt-files, implementer-brief).
Nothing links them, so none loads (`bin/setup.mjs:45` links `agent-skills/` only).
The folder also breaks this repo's own rule "this repo never holds bank data": the skills are distilled from bank logs.
All three are project-independent, so a per-repo folder would tie global lessons to one checkout.

## Goal

A moment-of-use lesson learned in any project or harness becomes a skill that fires at that moment in later sessions, on Claude Code, opencode and pi, and is versioned, synced and curated like the rest of the bank.

## Decisions

**Three skill owners; the bank edits only its own.**
System skills (`~/.agents/skills/`, installed by `npx skills`) belong to their installer; an update would overwrite a local edit.
Framework skills (`agent-skills/` in this repo) are this repo's code; changed by PR.
Learned skills live in the bank's `skills/` layer, and they are the only skills a bank write touches.
A lesson whose moment a system or framework skill already covers goes into a learned skill; at that moment both fire, since a harness loads every skill whose trigger matches.

**A fourth layer, `skills/<scope>/<name>/`.**
It sits beside `rules/`, `knowledge/` and `work/`; scope is `global` or a project name, routed by the trigger's recurrence domain as for rules.

**File format: rule conventions on the harness skill shape.**
A skill is a folder `skills/<scope>/<name>/SKILL.md`; folder because harnesses require it and a skill may carry helper files.
Frontmatter: `name` (equals the folder name), `description`, `source`, `created`.
`description` is the trigger line and the index line, replaces a rule's `summary:`, and is at most 250 characters.
`source` uses the rule forms: `user <YYYY-MM-DD> "<quote>"`, `file:line` or `commit <sha>`; never a URL.
Claude Code ignores unknown frontmatter keys (code.claude.com/docs/en/skills.md); opencode and pi are checked during build, and if either rejects them, `source` and `created` move to the body's last line.

**Who writes: two paths, as for rules.**
A work session writes on an explicit user order; the order is the approval, so no /curate step.
The session still checks the other ADR 0037 conditions for a new skill (a recurring moment, no learned skill owns it, enough content for a trigger description) and names the target and the reason in its reply.
/curate writes from logs after the user approves each proposal in the /curate session.

**Routing a user order: skill, rule or knowledge.**
The test is ADR 0037's rule clause 4.
A known moment ("when doing X") goes to a skill: edit the learned skill that owns that moment (matched by `description`), create one only when none does.
No moment that prompts a lookup, or the behaviour is the trigger itself: a rule.
A fact (what is true, not what to do): knowledge.
An order mixing a fact and a procedure splits: the fact to knowledge, the steps to a skill that points to the note.
The agent picks, says the choice and why in one line, and the user corrects it if wrong; no confirmation question first.

**Loading: global skills by link, project skills by an injected index.**
Global: at session start a sync links each `skills/global/<name>` into the Claude Code skills dir (`$CLAUDE_CONFIG_DIR/skills` when set, else `~/.claude/skills`); opencode reads the same dir.
pi gets `skills/global` through the adapter's `skillPaths` (ADR 0038, the `resources_discover` handler in `adapters/pi/bank.ts:140-143`), no links.
Project: the session-start context gains a section listing each `skills/<project>/<name>` of the current project, one line per skill: name, `description`, absolute path to `SKILL.md`; the agent reads the file when a trigger matches.
Project skills are not linked, because the harness skills dir is shared by sessions of every project and a repo's `.claude/skills/` is not bank-owned; they have no `/name` and no Skill tool call.
Not linked into `~/.agents/skills/`: that is the system skills' home, and opencode reads both it and `~/.claude/skills/`, so linking both would duplicate.

**The sync command.**
A new `bank skills-sync` command (one descriptor + one domain module), run by its own SessionStart hook entry and by the opencode adapter at session start; always exits 0.
"Ours" means a symlink whose realpath lies under `$MEMORY_BANK/skills/`.
It creates missing links, leaves an existing entry that is not ours untouched and prints one `conflict` line, removes ours whose target is gone, and treats EEXIST pointing at the same target as ok (parallel sessions).
Our own link pointing at a different bank skill dir (bank or skill moved) is replaced and reported `relinked`; `conflict` stays for foreign entries.
`bank uninstall` also removes ours.
Tests set a temporary `HOME` and `CLAUDE_CONFIG_DIR`, so no run leaves links in the real skills dir.

**When a change takes effect.**
An edit to an existing global skill is live at once on Claude Code (it watches skill dirs); a new skill needs the next session or `/reload-skills`.
A project skill edit is read at its next use; a new project skill appears in the next session's index.

**Description limits and `bank check`.**
Per skill: a `description` over 250 characters is an error.
Total: Claude Code lists skill descriptions within a character budget (`SLASH_COMMAND_TOOL_CHAR_BUDGET`; fallback 8,000 when unset) and, on overflow, drops the descriptions of the least-invoked skills first (code.claude.com/docs/en/skills.md, "Skill descriptions are cut short"); learned skills are the likely victims.
`bank check` sums name + description + 4 chars for every skill the harness lists (entries of the Claude Code skills dir, framework skills, enabled plugin skills and commands; `disable-model-invocation` and `skillOverrides` `off` skipped) and warns when the sum passes the budget read from `env.SLASH_COMMAND_TOOL_CHAR_BUDGET` in the Claude settings (8,000 when unset), naming that env key and `skillOverrides` as the remedies.
`bank check` also lints skill frontmatter (`name` = folder, `description`, `source`, `created`), warns when a learned skill name equals one in `~/.agents/skills/` or `agent-skills/`, and includes `skills/` in its secret scan.

**Migration.**
Move `auto-learn-skills/*` to `$MEMORY_BANK/skills/global/`; each gets `created` and the `source` of the bank rules merged into it (named in each body's "Merged from" line).
Delete `auto-learn-skills/` and its `docs/map.md:68` line; `bank setup` adds `skills/global` to the bank skeleton.
The bank write is outside this repo's git; the SessionEnd hook snapshots it.

## Protocol: communication examples

The protocol gains a Skills section and a short example block mapping user phrasings to actions.

| User says | Layer | Action |
|---|---|---|
| "lần sau viết brief cho implementer thì kèm lệnh test" | skill | edit learned `implementer-brief` (moment: writing a brief) |
| "khi deploy service Z thì làm các bước A, B, C" | skill | new `skills/<project>/` skill if no learned skill owns deploying Z |
| "khi sửa skill nhớ check X" | skill | edit learned `editing-agent-files`, not system `writing-for-agents` |
| "từ giờ đừng dùng em dash" | rule | `rules/global/` (no moment prompts a lookup) |
| "nhớ là bảng X nằm ở dataset Y" | knowledge | `knowledge/<project>/` note |
| "khi deploy Z dùng dataset Y, chạy A rồi B" | knowledge + skill | the dataset fact to a note, the steps to a skill pointing to it |

The shipped table lists write phrasings only: with three `read` rows added, `context protocol` reached 9,915 chars, over the 9,000 warn limit, and read routing already lives in the protocol Read section.

## Changes

1. `protocol/protocol.md`: Skills section (path, owners, who writes, routing test, format) and the example table; line 11 gains the session-on-order path for new skills.
2. `protocol/glossary.md`: Skills becomes a layer; "Skill: outside the bank" narrows to system and framework skills; /curate entry unchanged.
3. ADR 0037: Status gains "amended by docs/proposals/2026-10-30-skills-layer.md"; the skill paragraph points here.
4. `docs/spec/memory/`: layout gains `skills/`; `README.md:18` (rules as the only instruction layer) gains `skills/`.
5. `bank skills-sync` command, its hook entry, the opencode adapter call, pi `skillPaths`, uninstall clean-up; tests.
6. Session-start context section for project skills (`context skills` or inside an existing section, decided by the implementer brief); tests.
7. `bank check`: skill frontmatter lint, description limits, total-budget warning, name collisions, secret scan.
8. Migration of the three skills; `docs/map.md`.

## Deferred

- /curate skill route: separate backlog item, after this ships. It includes the decision ledger for skills: a declined skill proposal (new or edit) and a drafter skip are recorded in `curate/decisions.jsonl` with `layer: 'skill'`, so a rejected skill is not proposed again; today `bin/curate-ledger.mjs:17` accepts only `rule|note`, and `kind: new|edit` only on `rule` (line 20).

## Rejected

- **Keep `auto-learn-skills/` in this repo (option A, 2026-10-30):** bank data in a code repo, and global lessons tied to one checkout.
- **Edit system or framework skills on a bank write:** an installer update overwrites the edit, and framework skills change by PR.
- **Inject every skill as an index, no links:** loses the Skill tool and `/name` for global skills, and lists each linked skill twice.
- **Link project skills:** the harness skills dir is shared across projects; a repo's `.claude/skills/` is not bank-owned.
- **Link into `~/.pi/agent/skills/`:** ADR 0038 chose `skillPaths` for pi.
- **Sync inside `context`:** `context` is read-only stdout, and tests would write links into the real home.
- **No limit at all on descriptions:** the harness silently drops least-used descriptions on overflow.
