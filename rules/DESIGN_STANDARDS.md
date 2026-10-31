# Design standards
Product prompt files: `protocol/`, `agent-skills/`, `agents/`.

## File roles

| File | Holds | Never holds |
|-|-|-|
| `protocol/glossary.md` | what a term is: one definition per term | procedure (who does what, when) |
| `protocol/protocol.md` | what a session does in each bank layer; the Rules block (membership conditions) | term definitions, file formats, curate internals |
| `protocol/{knowledge,log,backlog,handoff}.md` | the format of one bank file type | when to write that file (`protocol.md` owns it) |
| `agent-skills/<skill>/SKILL.md` | steps the invoking agent runs: commands, what to show, what to ask, when to halt | how a spawned agent judges; script internals |
| `agent-skills/<skill>/references/` | terms and formats only that skill uses | bank terms (the glossary owns them) |
| `agent-skills/curate/agents/*.md`, `agents/*.md` | how one role judges, and its output schema | definitions owned elsewhere; orchestrator steps |

## Rules
- A sentence that fits two rows is two sentences, one in each file.
- Each term, condition, enum or format has one owner file; others point to it, never paraphrase it. Changing one: grep its old wording across `protocol/`, `agent-skills/`, `agents/` and fix each hit in the same commit.
- An agent file names the owner sections it receives, never restates them; adding a section updates that list in the same commit.
- A reader misread a line: rewrite that line in its owner file; never add a sentence in another file.
- Add a sentence only if it changes what the reader does; rationale and history stay out (they go to the log or proposal).
