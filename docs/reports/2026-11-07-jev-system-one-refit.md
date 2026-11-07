# Jev System One refit: can Luna use it today (2026-11-07)

Question (user, translated from Vietnamese): "Find out yourself whether the current Luna system can be improved with a System One model like Jev; if yes, how to apply it."
Status: report only; no code changed.
Supersedes [2026-10-18-jev.md](2026-10-18-jev.md); facts that did not change are cited there, not restated.
Source per fact: docs URL, `file:line`, or "probe 2026-11-07".

## Verdict
Not yet.
Replace nothing.
No site has a measured miss rate or cost pain.
The clean fit (eval judge) has 8 cases, too few to measure agreement at the 90% bar (one miss = 12.5 points), and Haiku is cheap.
Curate `keep` is the only site on real log text (volume of stub `signals:` lines uncounted; gain from a classifier would be accuracy only, unmeasured), so hosted Jev means adding TypeSafe as a new third-party processor of bank text, which is the user's decision.
The one forward path is a local System One spike, tracked as backlog item `feat-local-system-one-agreement-spike`.

## 1. Jev today (docs.typesafe.ai, read 2026-11-07)
- Live. `jev-1.14.0` released 2026-10-14; `jev-latest` points to it; 1.13.0 still listed. (https://docs.typesafe.ai/models.md)
- Endpoint `POST https://api.typesafe.ai/v1/systemone`, Bearer key. (https://docs.typesafe.ai/api.md)
- Types:
  - `noul`: returns P(yes) 0-1, no confidence field.
  - `choice`: choice, confidence, probabilities.
  - `score`: ordered levels, 1-10.
  - `box`: image.
- Many questions per request, evaluated in parallel and in isolation. (api.md)
- Price $0.042/1M input tokens, output free. Limits: 64k per request, 32k per question, 262k with the long-context header. (models.md)
- Rate limits per org; 429 with retry-after. (api.md)
- No local or offline option from TypeSafe. (models.md)
- Thresholds: `noul` 0.7 yes / 0.3 no, middle band in between. (https://docs.typesafe.ai/confidence.md)
- Pin the versioned id once thresholds are tuned. (models.md)
- Weak spots: literal reading, counting/math, comparing dates, double negatives, context rot, injection via `state`, first-option bias. (https://docs.typesafe.ai/model-jaggedness.md)
- Changes since the 10-18 report: 1.14 added the `box` type and better multilingual; nothing else.

## 2. Constraints changed since 2026-10-18
- Hosted Jev on real bank text adds TypeSafe as a new third-party processor of bank text: the user's decision.
  The curate extractor already sends real log text to Anthropic (`agent-skills/user-invoked/curate/agents/curate-extractor.md:5`, `model: haiku`).
  `docs/adr/0036-ollama-embeddings.md:1` ("Ollama as an optional external tool for note embeddings"), line 23 "localhost only; note text never leaves the machine", is a consequence of that embedding decision, not a bank-wide rule; it sets a localhost precedent for note text in embeddings only.
- `docs/adr/0037-layer-membership-definitions.md:9,24,53`: rules are resident by definition (not demotable); a task-tag/routing-table loading system is rejected as duplication.
  `bin/entity/rule.mjs:19` rejects `paths:` frontmatter.
  So per-prompt rule gating, the 10-18 "highest upside" (`docs/reports/2026-10-18-jev.md:52`), is ruled out.
- `TYPESAFE_API_KEY` is not set on this machine (checked 2026-11-07): no hosted live smoke possible.

## 3. Site table
| Site | Decides today, how | Jev type | Verdict + reason |
|---|---|---|---|
| Eval judge `eval/run.mjs:104-111` | `claude -p` haiku, 120s timeout, first line PASS/FAIL; model hard-coded. 8 of 33 cases use it: `stale` factory `eval/questions.mjs:14` (judge check :17; stale-1..3, called :197,:201,:205), `abst` factory `:21` (judge check :24; abstain-1..3, :210-212), temporal cases :220 and :229 (chronology rubrics, Jev weak spot). `stale` rubrics compare current vs old value, also date-adjacent. One recorded miss `eval/README.md:22` ("answer led with directory chatter; value 45s was right"): literal reading, also a weak spot. Fixtures are synthetic: no bank text leaves the machine. | `noul` | Fits, not worth it now: 8 cases too few to measure agreement at the 90% bar (one miss = 12.5 points); Haiku already cheap; no key to smoke. |
| Curate extractor `keep` `agent-skills/user-invoked/curate/agents/curate-extractor.md:32-35` | haiku sets `keep:false` only for circumstantial stub `signals:` lines; per batch up to 40000 chars (`bin/feature/curate/sections.mjs:116`); `keep:false` becomes drop `not-durable` (`bin/feature/curate/schema.mjs:14-15,43`). Input is real log text. | `noul` | Only site on real log text; gain would be accuracy, unmeasured (stub `signals:` volume uncounted). Spike first. Hosted needs the new-vendor decision (user's call). Labelled data is positives only, no negatives: `eval/curate-pilot/run.mjs:33` reads bank file `work/luna-bank-framework/docs/2026-10-24-curate-pilot-ground-truth-eval.json` (audited positives, labels fact/lesson/todo/null, status MISSED/PARTIAL/COVERED, no `keep` field); both `eval/curate-roles/cases.mjs:157,160` checks want `keep: true`. No source holds a `keep:false` example, yet `keep:false` is the only judgement the extractor makes (`curate-extractor.md:32-34`). |
| Extractor fact/lesson label `curate-extractor.md:45` (assignment), splitting `:29,44` | haiku labels each claim | `choice` | No: needs line context and multi-claim splitting. |
| Curate-pilot judge `eval/curate-pilot/run.mjs:131` | `opt.judgeModel` (default sonnet, `eval/curate-pilot/run.mjs:24`: `judgeModel: flag('judge-model', 'sonnet')`) grades each ground-truth point covered/partial/missed by semantic matching against arm output | `score` | No: `score`-shaped, but semantic substance match and offline-only; poor fit. |
| Curate drafter/writer per-claim choices (`curate-drafter.md:35-40`, `curate-writer.md`) | four-condition rule test, cross-document coverage, multi-step | none | No: multi-step reasoning. |
| log-stub error filter `bin/feature/log-stub.mjs:117-123` | regex (outage, denied, aborted, Exit code 1); "No LLM, never fails" (`:33`) | none | No: no measured miss. |
| Stub noise `bin/entity/stub.mjs:42-47`, `hasCuratable` `bin/feature/curate/sections.mjs:38-43` | deterministic | none | No: not known to miss. |
| 10-turn log nudge `bin/feature/context-check.mjs:11-24` | counter on a hook hot path | none | No: cross-turn judgement. |
| Rule gating (UserPromptSubmit) | rules always resident | `choice` | No: ruled out by ADR 0037. |
| Guards, git-guard, guard prefilter `bin/entity/guard-match.mjs:30-40`, `bank search` ranking (`bin/feature/search.mjs`, local BM25 + embeddings), validators | deterministic or safety | none | No: Jev is injectable. |
| Correction detection in log-stub (10-18 report row `:51`, which cited `bin/bank.mjs:321`) | n/a | n/a | Site no longer exists: `grep -n -i 'correct\|pushback' bin/bank.mjs bin/feature/log-stub.mjs bin/entity/stub.mjs` found none (2026-11-07). The extractor now takes user corrections from stub text (`curate-extractor.md:44`). |

## 4. Local System One is feasible (probe 2026-11-07)
- ollama 0.40.13, `qwen3.8:latest`, `/api/chat` with `think:false`, `logprobs:true`, `top_logprobs:3`, `num_predict:1`, temperature 0.
- Prompt "Is this message about billing?" on "I was charged twice this month." returned first token `Yes` logprob -0.036, `No` -3.637.
- So P(yes) = softmax over the Yes/No token logprobs gives a `noul`-shaped score on localhost, so no bank text leaves the machine.
- Calibration against the 0.7/0.3 bands is unmeasured.
- Endpoint-compatible clones (kev, SemIf-OpenJev) are cited in `docs/reports/2026-10-18-jev.md:39-41`; not verified to run here.

## 5. Why "not yet"
- No measured miss or cost pain at any site.
- Eval judge: clean fit but 8 cases (one miss = 12.5 points, too few for the 90% bar), Haiku-cheap, no key to smoke.
- Curate `keep`: the only site on real log text (gain would be accuracy, unmeasured), so hosted Jev needs the user to accept a new vendor.
- Rule gating: ruled out by ADR 0037.

## 6. How to apply when a reversal condition holds
1. Run spike `feat-local-system-one-agreement-spike` (bank backlog): a script scores yes/no with local logprobs on curate `keep` and eval-judge samples.
   First, label a sample of stub `signals:` lines as circumstantial or not: the existing data (`eval/curate-pilot/run.mjs:33` ground truth, `eval/curate-roles/cases.mjs:157,160`) holds positives only, no `keep:false` example.
   Then score `keep` against those labels, not only agreement with Haiku, and report both.
   Adopt only at >=90% agreement on Vietnamese-mixed logs (threshold carried from `docs/reports/2026-10-18-jev.md:63`).
2. If adopted, add one `classify(question, state)` helper behind the Jev wire shape (`questions` map, `noul` answer), proposed home `bin/infra/classify.mjs`, beside `bin/infra/env.mjs` (`envMs` gives the timeout override); first caller is the spike script.
   Localhost by default, env timeout override, so hosted Jev can replace the backend later without changing callers.
3. Start with thresholds 0.7/0.3, the hosted Jev docs' starting point (`confidence.md`); calibrate them in the spike.
   Swapping in a classifier keeps the batch Haiku call, so the gain is accuracy only, unmeasured.
   There is no per-claim Haiku path for `keep` (the extractor decides inside batches up to 40000 chars).
   The middle band keeps `keep: true` and is left for the drafter/writer to judge (they already judge membership, `curate-extractor.md:34`), never silently dropped.
4. Hosted Jev for the eval judge: needs `TYPESAFE_API_KEY` set AND a measured signal (repeated judge misgrades or visible judge cost), AND a case set grown enough to measure agreement (section 5); then a live smoke before merge.
   Chronology rubrics (`stale`, temporal) stay on Haiku: Jev weak spot.
   Fixtures are synthetic, so no ADR change.
   Hosted Jev for curate `keep` additionally needs the user to accept TypeSafe as a new processor of bank text.

## 7. Reversal conditions
- A measured Haiku judge or curate `keep` error rate that matters, or visible run cost: build the local helper.
- `TYPESAFE_API_KEY` set, plus a measured judge signal (repeated misgrades or visible judge cost), plus a case set grown enough to measure agreement, plus a live smoke: hosted Jev for the eval judge (chronology rubrics stay on Haiku).
- User accepts TypeSafe as a new processor of bank text: hosted Jev for curate `keep` reopens.
- ADR 0037 superseded: rule gating reopens.

## 8. Gaps
- Haiku cost and error rate at each site unmeasured.
- qwen3.8 calibration unmeasured.
- Jev self-consistency cookbooks and SDK install pages not read.
