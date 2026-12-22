# Prompt standards
Product prompt files: `prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/bots/`, `prompts/agents/`.

## Layers

| Layer | Path | Question it answers |
|-|-|-|
| Protocol | `prompts/protocol/` | shared rules (true whoever does it) |
| Role files | `prompts/bots/`, `prompts/commands/lead/`, `prompts/agents/` | who I am, what I own, what I never do |
| pstack | `prompts/pstack/` | how engineering work runs, and the bank's changes to it |
| Skills | `prompts/skills/` | the steps of one situation |

- Protocol-or-role test: true whoever does it = protocol; "a bot does X" or "a lead does X" = the role file.
- When role behaviour becomes a skill: only when it is both used in one rare, recognisable situation and several concrete steps long; else it stays in the role file.

## File roles

| File | Holds | Never holds |
|-|-|-|
| `prompts/protocol/glossary.md` | what a term is and where it lives: one definition per term | procedure (who does what, when), load mechanics, another file's conditions or format |
| `prompts/protocol/protocol.md` | what a session does with each bank entity; the Rules block (membership conditions) | term definitions, file formats, curate internals |
| `prompts/protocol/{knowledge,log,backlog,guard}.md` | the format of one bank file type; for guard.md also the guard effect rules and CLI usage | when to write that file (`protocol.md` owns it) |
| `prompts/protocol/kanban.md` | who has the right to move a backlog item's status (`Mover`) and shared lifecycle transitions (start to done) | item format and command flags (`backlog.md`); status definitions (glossary `Item status`); bot or lead procedures (`bot.md`, `lead/SKILL.md`) |
| `prompts/protocol/rule-skill.md` | how to name, write, and format a rule or skill body (and skill `description`) | when to write rules or skills, or rule membership conditions (`protocol.md` owns them) |
| `prompts/protocol/dispatch.md` | `Roles` (framework role → pstack need → file), `Presets` tables, and user-specified CLI/model choice | when to read it (`protocol.md` and the dispatching skills own it); model names (`prompts/pstack/models.md`); review steps (`prompts/commands/lead/SKILL.md`); bot or lead procedures (`bot.md`, `lead/SKILL.md`) |
| `prompts/pstack/` | how engineering work runs, and the bank's extensions, playbook overrides, and model/effort table (`models.md`) | bank entity protocol (`protocol.md`); bot or lead role ownership (`bot.md`, `lead/SKILL.md`) |
| `prompts/skills/<category>/<skill>/SKILL.md`, `prompts/commands/<cmd>/SKILL.md` | steps the invoking agent runs: commands, what to show, what to ask, when to halt | how a spawned agent judges; script internals |
| `prompts/skills/<category>/<skill>/references/`, `prompts/commands/<cmd>/references/` | terms and formats only that skill or command uses; the procedure of one conditional path | bank terms (the glossary owns them) |
| `prompts/bots/bot.md` | shared project-bot template rendered by `bin/entity/bot.mjs` from per-bot `bank-bot.json` (name, repos, preset): discuss/create/present tickets, write settled docs in the repo or record them in `Settled` for the lead, choose preset when launching leads or hiring researchers, start leads in terminals, reconcile status, account-switch decision (pointing to `switch-agy-account`), check receipts, merge on approval | lead steps (`prompts/commands/lead/SKILL.md`); hardcoded model names; multi-step rare situation procedures (skills) |
| `prompts/commands/curate/agents/*.md`, `prompts/agents/*.md` | how one role judges, and its output schema | definitions owned elsewhere; orchestrator steps |

## Layout
- `protocol.md`: one section per entity, named by its glossary term and nested as in the glossary (`## Work` holds `### Log`, ...); a policy for every bank file goes in `## Bank`.
- Inside a protocol section, every line is a bullet; action lines start `Read:`, `Write:` or `Change:`, in that order, with sub-bullets under the label; definition lines start with what they define (`Belongs:`, `File:`, `Format:`). No heading per verb.
- In a skill, command or bot step: a bold step title, then one bullet per instruction. Each bullet opens with its condition, then the verb; a reason follows after `:`, one clause at most. A step with several branches nests one sub-bullet per branch.
- One format per kind of line across a file: the same kind of line is never a bullet in one section and prose in another.
- A user's typical wording sits in parentheses beside the condition it triggers (`no moment ("từ giờ") → rule`); no example table restating a rule.

## Rules

### Ownership
- Each term, condition, enum or format has one owner file; others point to it, never paraphrase it. A parenthesised summary of an owner's content is a paraphrase: name the owner instead. A spawned agent that cannot receive the owner's section holds a verbatim copy. Changing one: grep its old wording across `prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/bots/`, `prompts/agents/` and fix each hit in the same commit.
- Editing a lead step: edit `prompts/commands/lead/SKILL.md` alone; `prompts/bots/bot.md` sends `/lead <id> <preset>` and holds no copy of lead steps.
- A sentence that fits two rows is two sentences, one in each file.
- A reader misread a line: rewrite that line in its owner file; never add a sentence in another file.

### Placement
- An instruction needed at one moment goes in the prompt the reader loads then (its skill or command), never in an always-loaded file.
- `protocol.md` and `glossary.md` hold only what any session may need; a moment only one skill or command reaches (the lead) is owned by that skill, and the protocol does not repeat its trigger.
- Never state how or when a file is loaded, linked or built (session start, INDEX, symlinks); state only what the reader does or tells the user.
- A `CLAUDE.md` line that restates a skill's trigger `description` is deleted and none is added: the skill already fires, and the line can create false exemptions.
- A product prompt never cites a bank skill (`$MEMORY_BANK/skills/`) by name or path: the bank changes per user and curate rewrites it; system and framework skills may be cited. A bank skill whose steps a prompt needs moves into that prompt.

### References
- An agent file names the owner sections it receives, never restates them; adding a section updates that list in the same commit.
- A step that needs a reference file's content says `Read <file>` at that step or earlier in the same section; naming the file ("per `X`", "format in `X`") loads nothing. Moving content into a reference file: give every moment that uses it a `Read` before the move lands.

### Editing
- Add a sentence only if it changes what the reader does; rationale and history stay out (they go to the log or proposal).
- Adding to `prompts/protocol/protocol.md` or `prompts/protocol/glossary.md`: run `node bin/bank.mjs check`: the session-start load stays under the context limit (no `warn: context session` line).

## Testing prompt changes
Applies to any edit of text an agent reads (`prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/bots/`, `prompts/agents/`, `rules/`, hook output in `bin/feature/session/context.mjs`).
Question answered: is the new text better, or at least not worse, than the old.
Renaming, moving or deleting a prompt file is a path change, not a wording change: run `node --test bin/prompt-refs.test.mjs` and fix every reported reference in the same commit (owner rule: `docs/policies/coding-standards.md`, `structure[prompt-refs]`).

Two layers:
- **Check** (CI, no tokens): `tools/check-prompts/check-prompts.mjs` on the diff, `bin/prompt-refs.test.mjs`, `bank check`, `check-playbooks`. Runs on every PR without asking.
- **Eval** (`probe`, `trigger`, `rank`, `compare`, `fails-on`, Live smoke): suggested with an estimated cost per scope (a few cases, part, full); a session runs only the scope the owner picks, which may be none. Probe included, no eval runs by default. Map: `eval/README.md`; single entry: `eval/run.mjs`.
- **Role eval suggestion**: suggest `eval/suites/roles` for edits to `prompts/commands/lead/`, `prompts/bots/bot.md`, `prompts/pstack/bank.md`, and `prompts/protocol/dispatch.md`; each role fix item adds its case to `eval/suites/roles/`.

Methods, their steps and commands: `prompts/skills/evaluation/evaluate-prompt-change/`.

To suggest an eval, pick the method by change kind:

| Change | Method |
|-|-|
| Wording, a pointer, a cited key or number | `probe` on the named suite/cases |
| How a role judges (`prompts/agents/`, curate agents) | `compare` on the role's suite |
| Steps of a skill, command or bot | `compare` replaying an input that failed or reaches the changed step |
| A skill `description` | `trigger` |
| Search ranking | `rank` |
| Bug fix regression check | `fails-on` on the case's `failsOn` SHA |
| Hook output, an adapter, a pipeline step | Live smoke |

For edits to `prompts/agents/reviewer.md` and `prompts/agents/implementer.md`, the role's suite to suggest is `eval/suites/agents` (method `scenario`).

- Write the check before running it: for a fix, see it fail on the old text (`fails-on`); for a behaviour-neutral change, old and new give the same result. A check that never failed proves nothing.
- Check final state and tool calls, never the agent's words. Script before judge.
- Compare old against new: same cases, harness and model; only the text differs; old = `origin/main`; at least 3 runs per text for a model method.
- Classify every fail before editing again: definition (text wrong), check (question wrong), infra (timeout, model error: rerun), flaky.
- Isolation: run every model method on a sandbox bank and an empty `CLAUDE_CONFIG_DIR`, never on the real bank or the user's CLI config.
- A green suite and a reviewer APPROVE do not replace an eval the owner picked; report each method run with its command, head SHA and result, and any picked method not run (a head that only got a merge or rebase was not re-run).
- A method that cannot run is reported as not run, never replaced by reasoning.
