# Audit bars proposal

Status: proposal for the owner's review; nothing here is approved.
Spec this serves: `docs/spec/audit/README.md` Piece 1 (bar) and Piece 2 (audit set); success lines and intent: `docs/goals.md`.
Approved bars land in the audit spec, in the row's part, with their date (audit spec, Piece 4 "Where the numbers live").
No row's data, history row or measured figure was read to write these bars.
Written by an opus thinker agent on 2026-11-15, briefed with the owner's goal and barred from reading measured data; the coordinating session checked one claim (no "avoidable waste share" is defined in `tools/session-analysis/`, grep 2026-11-15).

## How the bars were chosen

A line that the goal states as absolute ("no", "every", "does not happen again") gets a zero bar on owner-confirmed occurrences: a judge or script flags candidates, the owner confirms each one, and only confirmed ones count.
A line with a limit the system already declares, or a published reference, uses that number.
A line whose goal says only "falls" or "rises", with no basis for a number, gets a direction bar: no worse than the previous baseline on the same instrument.
A direction bar compares like with like: same window length, and for age-dependent shares the same age since writing.
A row whose measure is `missing`, or whose data cannot yet answer the claim, keeps no verdict until its recorder lands.
A cost line passes only in a period where the quality lines it is read beside pass their own bars; otherwise its verdict is void, as the goal says "while the quality lines hold".
Script rows use a rolling 30-day window at each weekly re-measure; judge rows use the 8-week re-audit sample (audit spec, Piece 4 "Cadence").

Alternatives considered:
- Absolute thresholds everywhere: a verdict on every row from the first measure, but most numbers would be arbitrary, a disguised anchor on today's numbers.
- Direction only everywhere: needs no basis, but ignores the goal's "no" and "every" wording and the declared `CONTEXT_WARN`; a stable bad rate would pass.

## Judge agreement

For every judge row, the owner labels 5 of each 20 sampled items (audit spec, judge rule 4).
Proposed minimum: the judge matches the owner on at least 4 of the 5 (80 percent); below that the number is not used and the judge prompt is revised, which starts a new baseline.
Source: LLM-judge agreement with human preference above 80 percent, the same level as human-human agreement (Zheng et al. 2023, MT-Bench, https://arxiv.org/abs/2306.05685).
For a zero-bar row, the owner also confirms every flagged occurrence, since one occurrence decides the verdict.

## Bars

| Line | Bar | Window | Reason | Source | Bar or no-verdict |
|---|---|---|---|---|---|
| orchestrate / High quality | At most 15 percent of merged PRs get a fix PR on the same files within 14 days | 30 days of merged PRs | First-delivery acceptance; rework share is the change-failure analogue | DORA change failure rate (see notes) | Bar, on the proxy |
| orchestrate / Verified | Zero PRs merged with no test call after the last commit; at least 18 of 20 sampled bodies name suite, result, head and untested parts | 30 days (script); 20 PRs (judge) | Goal says no result is called done unchecked | Goal wording; 18/20 judgement | Bar |
| orchestrate / No bugs from the process | Catchable fix items at most 5 percent of merged PRs | Per calendar month | Catchable bugs are a subset of change failures | DORA elite change failure rate | Bar once R5 lands; judge triage first |
| orchestrate / Consistency | At least 90 percent of runs match the kind's PR sections and steps, per model and platform split with 5 or more runs; at least 90 percent of runs named steps before running | 20 runs | Same shape whichever model runs it | Judgement | Bar on shape; split gap no-verdict until R2 |
| bank-memory / No repeated mistakes | Zero owner-confirmed recurrences of a recorded mistake | 8-week judge sample | Goal: does not happen again | Goal wording | Bar |
| bank-memory / Followed | Zero owner corrections for a violated rule or guard; guard-signal rate shown with no verdict | 30 days | Goal: holds in every session; ground truth is owner corrections | Goal wording | Bar on corrections; no-verdict on signals until R6 |
| bank-memory / Right requirement | At least 85 percent first-pass acceptance on tasks that used bank context | 20 closed items | Reads alongside High quality on the same scale | Same basis as High quality | No-verdict until R2 and R3 |
| bank-memory / Not misled | Zero `CORRECTS` lines labelled harm | 30 days | Goal: no wrong result traces to a bank item | Goal wording | Bar |
| curate / Survives | Each write month's corrected-or-invalidated share, at a fixed age of 60 days, no higher than the previous write month's at 60 days | Per write month | Goal: share falls | Direction; age match is judgement | Bar |
| curate / Reliable | Failed runs at most 5 percent of ended runs, excluding the infra class; zero `fix:` PRs on `bin/feature/curate/` for a bug the user found | Last 30 run ends; 30 days of PRs | Goal: user fixes no pipeline bugs | Goal wording (PRs); judgement (5 percent) | Bar |
| orchestrate / Lower cost at kept quality | Median USD per merged PR no higher than the previous baseline, in a period where High quality and Verified pass; avoidable waste under 15 percent of session cost as secondary | 30 days | Cost falls only while quality holds | Direction; 15 percent owner seed | Bar once R2 links runs to PRs |
| orchestrate / Time | Median PR `createdAt` to `mergedAt` under 24 hours; after R2, request-to-acceptance no higher than previous baseline | 30 days of merged PRs | Time to accepted result falls | DORA elite lead time; direction after R2 | Bar, on the proxy |
| orchestrate / Lean process | Bytes loaded per run no higher than the previous baseline; each loaded `SKILL.md` body under 500 lines | Per commit, weekly | Instructions stay small and shrink | Anthropic skill guidance; direction | Bar |
| bank-memory / Faster | With-bank median research tool calls below no-bank median by more than the `--repeat 3` spread | Each eval run | Goal: less research time including checking | Goal wording | Bar on tool calls; time after R7 |
| bank-memory / Worth its context | Unused-in-90-days share no higher than the previous 90-day measure | 90 days | Goal: share falls | Direction | No-verdict until R3 has 90 days |
| bank-memory / Lean context | Session-start chars under 20000 for every project | Each weekly measure | Goal: stays within a ceiling | `CONTEXT_WARN` (`bin/feature/context.mjs:21`) | Bar |
| curate / Valuable | Mean eval pass-rate lift (with minus without item) above zero by more than the `--repeat 3` spread | About 20 items, 8 weeks | Helps a task, not only loaded | Judgement | No-verdict until R3 and eval cases |
| curate / Cost per kept item | Cost per kept item no higher than the previous baseline, in a period where Survives and Good drafts pass | 30 days | Goal: cost per kept item falls | Direction | Bar |
| orchestrate / Autonomy | Unassigned user turns at most 10 percent of user turns, median over runs | 20 runs | User steps in only for assigned decisions | Judgement | Bar |
| orchestrate / Flexibility | At most 10 percent of runs per kind with an unwanted stop or workaround | 20 runs | One process runs every kind | Judgement | No-verdict until R2 records stop reasons |
| orchestrate / High confidence | At least 90 percent of sampled claims cite their evidence | 20 PRs and 10 reports | User relies on claims without rechecking | Judgement | Bar |
| curate / Captured | At most 3 of 30 curated items repeated by the user (owner-confirmed) | 30 items, next 30 days of logs | User does not give it again | Judgement | Bar |
| curate / Good drafts | Accepted share no lower than the previous baseline; review seconds per draft no higher than the previous baseline | 30 days of decisions | Goal: share rises, time falls | Direction | Bar on share; no-verdict on time until R4 |
| bank-memory / Used | Items used over items that applied no lower than the previous baseline | 30 days | Precondition for the other bank lines | Direction | No-verdict until R3 |
| bank-memory / Every platform | Every bank-memory line with a bar passes it on each platform that has data; a platform with no data reads "not measured" | Each line's own window | Goal: lines hold on each platform | Goal wording | Bar, derived |

## Per-row notes

- **High quality:** DORA change failure rate bands: elite 5, high 10, medium 15, low 64 percent (as listed by https://octopus.com/devops/metrics/dora-metrics/, reporting the 2024 DORA report; primary not fetched).
  The proxy overcounts: any fix PR touching an overlapping file counts, related or not.
  So the bar sits at the medium band, not elite.
- **Verified:** the script part counts a defect (calling unchecked work done), so the bar is zero.
  The body part measures reporting form, where a judge can misread one PR, so it gets 18 of 20.
- **No bugs from the process:** "catchable" is narrower than DORA's change failure, so the elite 5 percent applies to a stricter count.
  Small monthly counts make a direction bar flip on noise; an absolute bar avoids that.
- **Consistency:** a split with fewer than 5 runs shows its number with no verdict.
  A bar on the gap between splits' High quality rates waits for R2, which records model and platform per run.
- **Zero bars (No repeated mistakes, Followed, Not misled, Verified script part, Reliable PRs):** the goal states each as absolute.
  A failure opens a diagnosis (`docs/spec/practices/README.md` "Diagnosis"), which is the intended consequence, not a sign the bar is too strict.
- **Followed:** guard signals are the measure's data but not its ground truth (charter table), so they show with no verdict.
- **Survives:** older write months collect more corrections, so comparing months at different ages favours new months.
  60 days is judgement; any fixed age works if it stays fixed.
- **Reliable:** the 5 percent run-failure bar is judgement.
  Provider failures are out of scope (charter table), so the infra class is excluded.
  The `fix:` PR count cannot tell who found the bug; a failed bar starts a read of each PR, not an automatic verdict.
- **Lower cost at kept quality:** no code defining "avoidable waste share" exists in `tools/session-analysis/` (`signals.mjs` declares per-signal thresholds such as `SA_HIGH_CTX` 150000, not a share).
  The 15 percent bar waits on that definition.
- **Time:** DORA elite lead time is "less than a day" (same source as High quality).
  The proxy includes time waiting on the owner, which the charter puts out of scope, so 24 hours is a loose bar.
- **Lean process:** Anthropic's guidance: "Keep the `SKILL.md` body under 500 lines" (https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices).
  A rise passes only when a quality line rose in the same period, matching "while the quality lines hold".
- **Faster:** the noise margin comes from the eval's own `--repeat` spread (`eval/README.md`, "Variance").
- **Lean context:** `CONTEXT_WARN` 20000 is the system's declared total for rules, index and skills; `serve.html` shows the same `CTX_LIMIT = 20000` (`bin/feature/serve.html:1882`).
- **Valuable:** items whose case passes without the item (ceiling) show zero lift; read the mean beside the per-item share, which has no verdict.
- **Autonomy, Flexibility, High confidence, Captured:** these count shares of routine interaction, where class boundaries are fuzzy, so they get a tolerance instead of zero.
  The thresholds are judgement.
- **Used:** injected rules leave no read trace (audit spec, row Readiness), so an absolute share would undercount by design.

## Least sure

1. **Zero bars on absolute-wording lines:** if the owner reads "no" and "every" as aspirations, they fail on every measure and stop telling anything; a direction bar would replace them.
2. **DORA numbers:** taken from a secondary page; the primary 2024 report was not opened, and mapping change failure rate to the High quality proxy and to catchable bugs is an analogy, not a measurement.
3. **Time at 24 hours:** the proxy includes owner wait time, which the charter excludes, and DORA lead time measures commit to deploy, not request to acceptance.
4. **Avoidable waste under 15 percent:** the measure has no definition in code, so the bar sits on an undefined number.
5. **Judge agreement 4 of 5:** five items cannot estimate kappa (Landis and Koch 1977 bands need larger samples), and one disagreement moves the result from pass to fail.

## Sources

- MT-Bench, Zheng et al. 2023: https://arxiv.org/abs/2306.05685
- Octopus, DORA metrics: https://octopus.com/devops/metrics/dora-metrics/
- Anthropic skill authoring best practices: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
- Kappa interpretation, Landis and Koch table (NCBI): https://www.ncbi.nlm.nih.gov/books/NBK92287/table/executivesummary.t2/?report=objectonly
