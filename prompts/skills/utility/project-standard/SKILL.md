---
name: project-standard
description: Writing or editing a project's goal, spec, ADR, map or measures document. Use for what each document answers, what it holds, and what makes it good.
---

Each document answers one question; none stands in for another.
Correctness ("is the code right?") is judged against the spec; effectiveness ("does it work well?") against the goal and its measures.

## Goal

- **Answers:** what is this for, for whom, and what is success.
- **Holds:** one goal for the project and one per part (a component inside a part shares its goal); each has **Serves**, **Outcome**, **Success lines**. The project goal names a few end values (for example quality, cost, automation); each success line names in brackets the value it serves, or `precondition`.
- **Good when:**
  - It states outcomes, never mechanisms: a line only one design could meet is rewritten as the result that design serves; tools, steps and component names are absent.
  - Each success line names something counted, compared or labelled, and its direction ("falls", "rises", "holds in every session").
  - No line holds a bar: "most", "low share" and the like are absent.
  - No two lines describe the same thing; each line sits in the part that can move it.
- Each success line gets at least one measure; the goal may be settled before measures are chosen.
- Before settling a goal, a reviewer briefed on the owner's intent, not the author's reasoning, checks it; the owner accepts findings individually.

## Spec

- **Answers:** how must the component behave, including when it fails. It can be written before the code.
- **Holds, in order:**
  1. **Purpose:** one sentence pointing to the goal.
  2. **Terms:** terms only this component uses; shared terms point to the project glossary.
  3. **Owners:** the normative files that define running behaviour (protocol, playbook, agent or skill prompts); the spec points to them and never restates them. Code is not an owner: its behaviour is proven by a test.
  4. **Interfaces:** what the whole component reads from and writes to each other part.
  5. **Steps:** per step one **Trigger/Input** line and one table: Input | Condition (`normal` first, then each failure) | Observable result (output, exit code, file written, message) | On failure (state left behind, what resumes it, what the user sees) | Proven by.
  6. **Invariants:** what holds at every step, each with Proven by.
  7. **Reference:** informative context only: ADRs, proposals, map.
  8. **Open:** "code versus intent" (`path:line` where code looks wrong against the goal) and "undecided".
- **Proven by:** `test: <file> "<test name>"` (code enforces it), `prompt: <file> § <heading>` (an agent follows text; nothing enforces it), or `none`. Find unproven behaviour by searching the column for `none` or `prompt`.
- Change the spec in the same PR as the behaviour it specifies.
- To test a spec, give a fresh agent the spec without the code and ask it to predict cases from past bugs; compare its answers with the code.
- **Good when:**

| Criterion | Meaning |
|---|---|
| Complete | Every step and input has a normal row and a failure row |
| Proven | Every row names its Proven by; a `test:` names a test that exists and asserts that row |
| Checkable | Each sentence is true or false |
| Unambiguous | Two readers predict the same behaviour |
| Tied to the goal | Each behaviour serves a success line of the goal |
| Behaviour only | No rationale (ADR) and no internals: no code paths, line numbers or function names outside Open; constants by name, never by value; output format only where another part parses it |

## ADR

- **Answers:** why this way, and what was rejected.
- **Holds:** one settled decision, its context, each rejected option with its reason, and its status (accepted, superseded by).
- **Good when:** the decision is one sentence a reader can apply; each rejected option has a reason; it is never edited after acceptance except its status line. A proposal is not an ADR: it holds options before the decision.

## Map and architecture

- **Answers:** where the code lives and how it runs.
- **Holds:** parts and their folders, main flows, data layout, where to change what.
- **Good when:** it is derived from the code and matches it; it states no requirement (spec) and no reason (ADR).

## Measure, baseline, bar

- **Answers:** what level a success line is at, and what level passes.
- **Holds:** per success line: the measure (field read, data source, script that computes it), the baseline (last value with its date, or a comparison arm), the bar (value set by the user, with the date).
- **Good when:** the number is produced by a script that reads the data, not by hand; the bar was set before the data was read; a line with no bar shows the number and no verdict.
