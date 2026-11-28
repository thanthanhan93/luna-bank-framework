# Design standards
Product prompt files: `prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/agents/`.

## File roles

| File | Holds | Never holds |
|-|-|-|
| `prompts/protocol/glossary.md` | what a term is and where it lives: one definition per term | procedure (who does what, when), load mechanics, another file's conditions or format |
| `prompts/protocol/protocol.md` | what a session does with each bank entity; the Rules block (membership conditions) | term definitions, file formats, curate internals |
| `prompts/protocol/{knowledge,log,backlog,guard}.md` | the format of one bank file type; for guard.md also the guard effect rules and CLI usage | when to write that file (`protocol.md` owns it) |
| `prompts/protocol/kanban.md` | who moves a backlog item through its statuses and when (start to done) | item format and command flags (`backlog.md`); status definitions (glossary `Item status`) |
| `prompts/protocol/rule-skill.md` | how to name, write, and format a rule or skill body (and skill `description`) | when to write rules or skills, or rule membership conditions (`protocol.md` owns them) |
| `prompts/protocol/dispatch.md` | target CLI per delegate, subagent vs Orca worker, framework role → `Models` row | when to read it (`protocol.md` owns it); model names (`prompts/pstack/models.md`); Orca flags (`prompts/pstack/orca.md`) |
| `prompts/skills/<category>/<skill>/SKILL.md`, `prompts/commands/<cmd>/SKILL.md` | steps the invoking agent runs: commands, what to show, what to ask, when to halt | how a spawned agent judges; script internals |
| `prompts/skills/<category>/<skill>/references/`, `prompts/commands/<cmd>/references/` | terms and formats only that skill or command uses; the procedure of one conditional path | bank terms (the glossary owns them) |
| `prompts/commands/curate/agents/*.md`, `prompts/agents/*.md` | how one role judges, and its output schema | definitions owned elsewhere; orchestrator steps |

## Layout
- `protocol.md`: one section per entity, named by its glossary term and nested as in the glossary (`## Work` holds `### Log`, ...); a policy for every bank file goes in `## Bank`.
- Inside a protocol section, every line is a bullet; action lines start `Read:`, `Write:` or `Change:`, in that order, with sub-bullets under the label; definition lines start with what they define (`Belongs:`, `File:`, `Format:`). No heading per verb.
- One format per kind of line across a file: the same kind of line is never a bullet in one section and prose in another.
- A user's typical wording sits in parentheses beside the condition it triggers (`no moment ("từ giờ") → rule`); no example table restating a rule.

## Rules
- A sentence that fits two rows is two sentences, one in each file.
- Each term, condition, enum or format has one owner file; others point to it, never paraphrase it. A parenthesised summary of an owner's content is a paraphrase: name the owner instead. A spawned agent that cannot receive the owner's section holds a verbatim copy. Changing one: grep its old wording across `prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/agents/` and fix each hit in the same commit.
- An agent file names the owner sections it receives, never restates them; adding a section updates that list in the same commit.
- A product prompt never cites a bank skill (`$MEMORY_BANK/skills/`) by name or path: the bank changes per user and curate rewrites it; system and framework skills may be cited. A bank skill whose steps a prompt needs moves into that prompt.
- Never state how or when a file is loaded, linked or built (session start, INDEX, symlinks); state only what the reader does or tells the user.
- An instruction needed at one moment goes in the prompt the reader loads then (its skill or command), never in an always-loaded file.
- A reader misread a line: rewrite that line in its owner file; never add a sentence in another file.
- Add a sentence only if it changes what the reader does; rationale and history stay out (they go to the log or proposal).
- Adding to `prompts/protocol/protocol.md` or `prompts/protocol/glossary.md`: run `node bin/bank.mjs check`; the `warn: context session` line stays absent.

## Invariants (the check that holds each)
- Session-start load stays under the context limit: `node bin/bank.mjs check` (`warn: context session`).
- Every protocol file has a row in File roles: review item until a test covers it.
- Owner-only wording (one owner per term): review item.

## Testing prompt changes
Applies to any edit of text an agent reads (`prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/agents/`, `rules/`, hook output in `bin/feature/context.mjs`). Question answered: is the new text better, or at least not worse, than the old.

Pick the cheapest rung that can catch the change; climb only when it cannot.

| Rung | Checks | Model | Run |
|-|-|-|-|
| Dry self-check | fixtures and harness load, batch plan | no | `node eval/run.mjs --dry` |
| Unit tests, bank check | code logic, bank format, context budget | no | `node --test --test-reporter=dot bin/ adapters/ tools/`; `node bin/bank.mjs check` |
| Search eval | ranking of fts, sem, hybrid vs rg | no | `node eval/search.mjs` |
| Session eval | bank changes agent behaviour (recall, rules, leakage, writes) | yes | `node eval/run.mjs --only <ids> --repeat 3` |
| Curate roles | extractor, writer, drafter on fixture cases | yes | `eval/curate-roles/README.md` |
| Pilot | a pipeline step finds the audited points | yes | `eval/curate-pilot/README.md` |
| Smoke | a real flow runs end to end in a sandbox bank | yes | `eval/curate-pilot/setup.sh`, then `/curate` |

- Write the question first and see it fail on the old text: a test that never failed proves nothing.
- Check final state and tool calls, never the agent's words. Script before judge.
- Compare old against new: same questions, harness, model; only the text differs; old = `origin/main`; `--repeat 3`.
- Classify every fail before editing again: definition (text wrong), check (question wrong), infra (timeout, model error: rerun), flaky.
- Isolation: the harness sets `MEMORY_BANK` and `CLAUDE_CONFIG_DIR`; run smoke only on a sandbox bank, never on the real one.
