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

## Spec

- **Answers:** how must the component behave, including when it fails.
- **Holds, in order:**
  1. **Purpose:** one sentence pointing to the goal.
  2. **Terms.**
  3. **Steps:** per step **Input**, **Accepts**, **Rejects** (and how: exit code, message, skip), **Check owner** (code module, agent prompt or the user), **On failure** (state left behind, what resumes it, what the user sees).
  4. **Invariants:** what holds at every step.
  5. **Interfaces:** what it reads from and writes to each other part.
  6. **Reference:** ADRs, proposals, map.
  7. **Open:** "code versus intent" (`path:line` where code looks wrong against the goal) and "undecided".
- **Good when:**

| Criterion | Meaning |
|---|---|
| Complete | Every step and input has a normal path and a failure path |
| True | It matches the code; each failure behaviour cites `path:line` |
| Checkable | Each sentence is true or false |
| Unambiguous | Two readers predict the same behaviour |
| Tied to the goal | Each behaviour serves a success line of the goal |
| Behaviour only | No rationale (ADR) and no internals (code) |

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
