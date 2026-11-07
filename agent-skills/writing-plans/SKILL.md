---
name: writing-plans
description: Use when you have a spec or requirements for a multi-step task, before touching code, or when /orchestrate needs a plan for a claimed backlog item.
---

# Writing Plans

## Overview

Write an implementation plan for an engineer who has not seen this codebase or this spec. Assume they write idiomatic code in the project's language once they know the exact interface and the exact test. What they cannot know is what you decided: which files, which names and signatures, which values from the spec, which tests prove each task. Document those. DRY. YAGNI. TDD. Frequent commits.

Announce: "I'm using the writing-plans skill to create the implementation plan."

## Plan location

Save to the bank: `$MEMORY_BANK/work/<project>/docs/<YYYY-MM-DD>-<slug>-plan.md` (`$MEMORY_BANK` defaults to `~/bank`; this repo never holds bank data). Slug per the glossary Work doc entry. After saving, when the plan implements a backlog item, write `Plan: <path relative to $MEMORY_BANK>` on the claimed item as the last header line (format in `protocol/backlog.md`).

## Verify before writing

You may be far from the code. Verify every structural claim about existing files (headings, signatures, whether a mechanism exists) by reading the real file before writing it into a task.

## Scope check

If the spec covers multiple independent subsystems, propose separate plans: one per subsystem, each producing working, testable software on its own.

## Large plans

A plan of more than 8 tasks is written as a level-1 plan, then one level-2 plan per slice. A plan of 8 tasks or fewer stays flat.

- **Level 1:** fixes every decision two or more slices share: which slices exist, what each leaves true, their order, the contracts between them, and the rules all of them follow. Each slice is then planned, built and reviewed alone, and a finding inside one slice changes only that slice's plan.
  A line belongs in level 1 iff all hold:
  1. Traced: it carries out a proposal decision (cite path:lines) or is the slicing, order, contracts or delivery of the slices; any fact it adds is read from the current code, a doc or a proposal line, or names the slice-0 probe that establishes it; it adds no design choice.
  2. Shared: two or more slices read it, or it orders slices.
  3. Stable: written in paths, exported names, CLI commands and shapes; no code line numbers, no task lists.
  4. Checkable: true or false on the branch head when its slice ends.
  Place each draft line by the first question answered yes; a line that needs a fact no code, doc or proposal line gives also gets a probe task in slice 0:
  1. Needs a design choice, or the proposal is wrong or contradicts itself: stop and return the question, the proposal changes first.
  2. Restates a repo rule or a proposal line: cite it.
  3. Read by two or more slices, or orders them: level 1.
  4. Else: the level-2 plan of the slice that uses it.
- **Slices:** each has an `Estimate` in tasks, one per behaviour in its true-after-merge line, sized per "Task right-sizing"; a slice holds at most what a flat plan holds. Cut only where the estimate passes that, or where a later part's tasks cannot be written before an earlier part's code or probe result exists. `Blocked by` names its reason, a seam, a file both slices edit or a probed fact: no reason, no edge.
  A rule that gives a slice work is also in that slice's true-after-merge line, so its `Estimate` counts it.
  Each slice ends with the suite green: a file a test pins to the code (a generated catalog, a map of names) changes in the task that changes that code, never in a later slice.
  Slice 0 exists only when a fact needs probing: one probe task per fact; true after merge: each fact is a proposal line with its source. A slice that reads a probed fact is blocked by slice 0 (that fact). A probe task's steps are the command, its recorded output and the proposal line it writes; it has no test. A recorded test fixture is not a probed fact: the slice whose test reads it records it.
- **Level 2:** one plan per slice, in the format below. Each task's Produces and Consumes for a seam copy the seam-table text verbatim. A slice plan over the flat-plan size splits into two slice plans on the same seams; a seam added or changed reopens level 1.
- **Write:** one task per write call for a level-1 and a level-2 plan alike, never the whole plan in one write.

Level-1 templates:

```markdown
Delivery: one PR | one PR per slice

## Rules
- <rule> (<proposal path:lines or repo rule>; slices: all | <N, M>)

## Slices
1. <name> - true after merge: <one checkable line>
   Spec: <path:lines>
   Estimate: <n> tasks
   Blocked by: none | <slice> (<seam name, shared file or probed fact>), ...

## Seams
| Name | Signature or shape | Produced by | Consumed by |
|-|-|-|-|
| <name> | <exact signature or shape> | <slice> | <slices> |
```

## File structure

Before defining tasks, map out which files will be created or modified and what each one is responsible for. This is where decomposition decisions get locked in.

- One clear responsibility per file. Files that change together live together; split by responsibility, not technical layer.
- In existing codebases, follow established patterns. If a file you are modifying has grown unwieldy, including a split in the plan is reasonable.

## Dependency edges

Each task declares `Blocked by:`: the task numbers that must complete first, or `none`.

- A task's Consumes must be Produced by a task it is blocked by.
- Tasks that share a file or a contract block each other. Pin the shared contract (exact schema, shape) in the blocking task's Produces block before either runs.
- /orchestrate runs unblocked tasks in parallel, each in its own worktree, merging as they finish. Edges, not waves, decide concurrency: declare the true minimum.

## Task right-sizing

A task is the smallest unit that carries its own test cycle: one behaviour plus its test, at most two non-test files. Fold setup, configuration, scaffolding and documentation into the task whose deliverable needs them. Split only where a reviewer could reject one task while approving its neighbour.

A wide mechanical change (one narrow edit fanned across many files) is the exception: split it expand-contract into batches, each batch its own task, each file's one-line change listed line-by-line in the brief.

## Step granularity

Each step is one action with a checkable result: write the failing test; run it to see it fail; implement the minimum; run the tests to see them pass; commit.

## Plan header

```markdown
# <Feature> Implementation Plan

> Run under /orchestrate.

**Goal:** <one sentence>

**Architecture:** <2-3 sentences>

**Spec:** <path to the spec/design doc this plan implements>

## Global Constraints

<the spec's project-wide requirements, one line each, exact values verbatim;
every task implicitly includes this section>

## Review Focus

<failure modes the spec implies but no task's tests exercise, most likely
first, one line each; each line gets its test in the task that owns the code>
```

## Task structure

````markdown
### Task N: <name>

**Files:**
- Create: `exact/path`
- Modify: `exact/path:123-145`
- Test: `exact/path`

**Blocked by:** none

**Interfaces:**
- Consumes: <what this task uses from earlier tasks - exact signatures>
- Produces: <what later tasks rely on - exact names, parameter and return types>

- [ ] **Step 1: Write the failing test**

```<lang>
<test code with the spec's exact values>
```

- [ ] **Step 2: Run it, expect FAIL**

Run: `<test command>`
Expected: FAIL with `<telling message>`

- [ ] **Step 3: Implement `<signature>` in `exact/path`**

One line on the approach when the signature and test leave a choice; a code
block only for an algorithm they do not determine.

- [ ] **Step 4: Run it, expect PASS**

Run: `<test command>`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add <files>
git commit -m "<message>"
```
````

## What a step contains

A step is done when the implementer can write exactly one reasonable thing from it: unambiguous, not complete.

- A test step: the test's name and assertions as code, with the spec's exact values.
- A code step: the exact signature, the file it lives in, the values the spec pins. The implementer writes the body; a body appears only for an algorithm the signature and tests do not determine.
- A verification step: the command and the output that means it passed.
- A reference to another task: that task's Interfaces block says what to use; the plan does not repeat its code.

A plan is the set of decisions the implementer cannot make alone. A plan longer than the code it describes has written the code instead.

## Execution bookkeeping

/orchestrate appends these lines to the plan's progress ledger as work lands; the planner pre-formats nothing.

- Task completed: `Task <N>: done <commit7>` (optional note in parens, e.g. a redo's fix sha).
- A decision made during execution that later tasks depend on: `Ruling: Task <N>: <what changed and why>`, naming the later tasks it binds.
- A level-1 review finding that belongs to one slice, on the level-1 plan: `For slice <N>: <finding>`; that slice's planner receives it.

A done line is history; a Ruling is binding. A task dispatch that consumes a task with Rulings must carry them to the implementer.

## Self-review

Run against the spec yourself, no subagent:

1. Spec coverage: point to a task for each requirement; list gaps.
2. Step scan: every step lets the implementer write exactly one reasonable thing. A line that decides nothing is a gap; a body the signature and tests already determine is a transcript. Fix both.
3. Type consistency: names and signatures match across tasks.
4. Edges: every Blocked by names a task whose Produces covers the Consumes; shared-file tasks block each other.
5. Review Focus: each line has its test in the owning task; an empty section means you checked and found none, not that you skipped it.
6. Existing tests: for each behaviour a task changes, grep the tests that exercise it; name each one whose expectation changes and its fix in that task, and check each new test's input reaches the code it asserts on (a matcher or guard clause can return first).
7. Proportion: a plan several times longer than its spec is a transcript of the program. Replace bodies with signatures, test names and assertions; keep each step unambiguous.

Fix inline and move on.

## Execution handoff

Link the plan for your human partner to review. Execution runs through /orchestrate when they invoke it; without orchestration, implement the plan inline task by task, each with its test cycle, and close with one review of the whole branch.

Skip this section when /orchestrate's planner runs the skill: it hands the plan to reviewer itself.
