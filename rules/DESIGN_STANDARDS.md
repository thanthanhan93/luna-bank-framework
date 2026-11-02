# Design standards
Product prompt files: `protocol/`, `agent-skills/`, `agents/`.

## File roles

| File | Holds | Never holds |
|-|-|-|
| `protocol/glossary.md` | what a term is and where it lives: one definition per term | procedure (who does what, when), load mechanics, another file's conditions or format |
| `protocol/protocol.md` | what a session does with each bank entity; the Rules block (membership conditions) | term definitions, file formats, curate internals |
| `protocol/{knowledge,log,backlog,handoff}.md` | the format of one bank file type | when to write that file (`protocol.md` owns it) |
| `agent-skills/<skill>/SKILL.md` | steps the invoking agent runs: commands, what to show, what to ask, when to halt | how a spawned agent judges; script internals |
| `agent-skills/<skill>/references/` | terms and formats only that skill uses; the procedure of one conditional path | bank terms (the glossary owns them) |
| `agent-skills/curate/agents/*.md`, `agents/*.md` | how one role judges, and its output schema | definitions owned elsewhere; orchestrator steps |

## Layout
- `protocol.md`: one section per entity, named by its glossary term and nested as in the glossary (`## Work` holds `### Log`, ...); a policy for every bank file goes in `## Bank`.
- Inside a protocol section, every line is a bullet; action lines start `Read:`, `Write:` or `Change:`, in that order, with sub-bullets under the label; definition lines start with what they define (`Belongs:`, `File:`, `Format:`). No heading per verb.
- One format per kind of line across a file: the same kind of line is never a bullet in one section and prose in another.
- A user's typical wording sits in parentheses beside the condition it triggers (`no moment ("từ giờ") → rule`); no example table restating a rule.

## Rules
- A sentence that fits two rows is two sentences, one in each file.
- Each term, condition, enum or format has one owner file; others point to it, never paraphrase it. A parenthesised summary of an owner's content is a paraphrase: name the owner instead. A spawned agent that cannot receive the owner's section holds a verbatim copy. Changing one: grep its old wording across `protocol/`, `agent-skills/`, `agents/` and fix each hit in the same commit.
- An agent file names the owner sections it receives, never restates them; adding a section updates that list in the same commit.
- Never state how or when a file is loaded, linked or built (session start, INDEX, symlinks); state only what the reader does or tells the user.
- A reader misread a line: rewrite that line in its owner file; never add a sentence in another file.
- Add a sentence only if it changes what the reader does; rationale and history stay out (they go to the log or proposal).
- Adding to `protocol/protocol.md` or `protocol/glossary.md`: run `node bin/bank.mjs check`; the `warn: context total` line stays absent (rules + index + skills under `CONTEXT_WARN` in `bin/feature/context.mjs`).
