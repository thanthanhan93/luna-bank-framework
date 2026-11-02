# Grill round 3: final Resolution texts (all topics)

Stop rule (`grilling-process.md`): a topic is done only after a round where both critics reply no amend and no Missing.
Input: `## Resolution` in 02, 04, 05, 06; `## Proposal shape` in `../map.md`; summary "Decisions only you can make".

## Round 3 verdicts

### Red-team (70)
- 02, Proposal shape, summary: no amend.
- 06 amend: signal bullet lists fields as closed while 04/05 added `agent_id`, `cap`, relay delivered/pending: list record kinds and point to 05 for fields; "fails open by default ... per-guard choice is topic 04" is stale (04 settled fail open only).
- 05 amend: (a) a new version of a removed id, removed again, overwrites `.removed/<id>/` and loses the `not-expected` record: keep a list of `removed:` blocks; (b) namespace "across all scopes"; (c) a missing `node` or dispatcher file writes no record on Claude Code: detect by absence (zero run records in a session with guards on that event), reported by `bank check` or at session start; (d) dispatcher timeout below the adapter timeout (opencode `BANK_ADAPTER_TIMEOUT_MS`, default 5000), both overridable; (e) `add`/`edit` write atomically (exclusive folder create; temp file plus rename), race test with a late claimant; (f) claimed fact error: `SECRETS` not used by `bank check`.
- 04 amend: ask under bypass: Resolution says "treated as block", round-1 lookup verdict said lint warns "may not reach the user"; lint is static and cannot know the mode: warn, record at runtime whether the ask reached a user, verify live; "reported at once" floods under load: report once per guard per session, record every failure.
- Missing: declined guard drafts have no record (`bin/entity/ledger.mjs:28` allows rule|note|skill), so /curate re-proposes from the same lessons: planning item, a `guard` ledger layer for declines and drafter skips.

### Lead resolution, round 3
- (f) rejected with evidence: `bin/feature/check.mjs:18,94,102` imports and applies `SECRETS`; the text stands.
- All other items taken and written into the Resolutions (06 signal and fail-open lines; 05 removal list, all scopes, absence detection, timeout order, atomic writes; 04 ask wording, report once per guard per session; Missing as a planning item in 06 and Proposal shape).
- Sent back for round 4.

### Reviewer (e4)
- Confirmed fixed: 06 fail-open line; 05 all scopes, timeout order, absence detection, atomic writes; 04 report once per guard per session. No amend: 02, summary decisions.
- 06 amend: `add --import` leaves the original registration, so the behaviour fires twice, and removing it would edit harness config: import writes the declaration and tells the user which registration to delete by hand; import needs a witness (usually a user order).
- 05 amend: (1) the dispatcher is a short-lived spawn per event, so no process holds a per-session counter: each invocation appends one small line of guards that ran plus fire, error, cap, relay lines; drop "at session end"; (2) `.removed/<id>/` overwrites an earlier version's declaration: `.removed/<id>/<declaration-hash>/` with the list beside it.
- 04: `updatedInput` (announced rewrite) without a permission decision UNVERIFIED: add to live checks; Missing: several guards on one event return one reply: block beats ask beats the rest, messages joined with guard ids.
- Proposal shape amend: the glossary target of 600 chars is below the definition's own 652: one short paragraph, about 800.

### Lead resolution, round 3 (reviewer)
All taken and written into the Resolutions and the summary's unverified list. Round 4 to both.

## Round 4 verdicts

### Red-team (70)
- (f) conceded. 06, 04, Proposal shape: no amend. Missing: none.
- 05 amend: aggregated runs flushed only at fire, error or session end contradict absence detection (a quiet crashed session looks like a dead dispatcher); fix: a start line written at once.

### Lead resolution, round 4
- Already resolved by the reviewer's round 3 fix, which red-team read before it landed: every dispatcher invocation appends its line immediately (no aggregation, no session-end flush), so absence detection reads any line; 05 wording tightened to say so. Sent to red-team for confirmation.

### Reviewer (e4)
- No amend on 06, 05, 04, 02, map, summary; Missing: none (re-read current texts, each round 3 item confirmed).

### Red-team (70), addendum on current texts
- 06, map: no amend (import double-firing acceptable while `bank check` reports the original as unowned). Missing: none.
- 05 amend: "exits at once when no guard matches" could skip the line on a prefilter miss: always append when the event has guards; a miss is a run.
- 04 amend: two announced rewrites on one input cannot be joined: lint rejects overlapping rewrite guards, or apply in fixed order; block beats rewrite.

### Lead resolution, round 4 (red-team)
- 05 taken as worded.
- 04: the lint rejects overlapping rewrite guards (simpler and predictable; ordered chaining hides one guard's input from the next); no rewrite applies when any guard blocks.
- Round 5 to both on these two lines.

## Round 5 (two changed lines: 05 Registration, 04 merge)

### Red-team (70)
- 05, 04: no amend. Missing: none.
- Planning note (engine detail, no contract change): overlap of two regexes or `check.mjs` is not statically decidable; the lint reads "overlap" as same event and same tool name.

### Reviewer (e4), round 5
- 05 amend (wording): split the timeout sentence; "declared on the event" means for that event and the running CLI (a `cli`-excluded guard does not count); volume measured in planning.
- 04 amend: overlap is undecidable for regex, glob or `check.mjs`; lint is best effort; runtime rule: two rewrites firing on one input, neither applies, original input proceeds, `error` naming both ids.
- Missing: none.

### Lead resolution, round 5
- Both taken as worded (red-team's planning note on overlap agrees: lint reads overlap as same event and tool name).
- Round 6 to both on the two reworded lines.

## Round 6
### Red-team (70)
- 05 amend: absence check must count only guards for the session's CLI (else an opencode session with only a claude-code guard false-alarms). Taken.
- 04: no amend. Missing: none.
### Reviewer (e4), round 6
- 05 (incl. red-team's absence line): no amend.
- 04 amend: same event and tool name does not show overlap (disjoint `npm`/`sudo` regexes); the runtime rule already makes real overlap safe; lint becomes a warning. Missing: none.

### Lead resolution, round 6
- 05 absence line taken (red-team); 04 lint is a "may overlap" warning (reviewer; simpler of the two options). Round 7 to both.

## Round 7 (final)
- Red-team (70): no amend on 04, 05. Missing: none.
- Reviewer (e4): no amend on 04; all six tickets, `map.md` and the summary clean. Missing: none.
Stop rule met: tickets 02, 04, 05, 06 closed.
