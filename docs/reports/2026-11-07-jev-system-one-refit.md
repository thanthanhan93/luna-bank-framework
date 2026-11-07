# Jev System One refit: can Luna use it today (2026-11-07)

Question (user, translated from Vietnamese): "Find out yourself whether the current Luna system can be improved with a System One model like Jev; if yes, how to apply it."
Status: report only; no code changed.
Updates [2026-10-18-jev.md](2026-10-18-jev.md); facts that did not change are cited there, not restated.
Source per fact: docs URL, `file:line`, or "probe 2026-11-07".

## Verdict
Not yet.
Replace nothing.
No site has a measured miss rate or cost pain.
The clean fit (eval judge) is rare and Haiku-cheap.
The only volume site (curate `keep`) carries bank text, so hosted Jev is blocked by ADR 0036.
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
- `docs/adr/0036-ollama-embeddings.md:23`: "Network: localhost only; note text never leaves the machine."
  Hosted Jev on real bank logs or notes violates it unless the ADR is amended (user's call).
- `docs/adr/0037-layer-membership-definitions.md:9,24,53`: rules are resident by definition (not demotable); a task-tag/routing-table loading system is rejected as duplication.
  `bin/entity/rule.mjs:19` rejects `paths:` frontmatter.
  So per-prompt rule gating, the 10-18 "highest upside" (`docs/reports/2026-10-18-jev.md:50`), is ruled out.
- `TYPESAFE_API_KEY` is not set on this machine (checked 2026-11-07): no hosted live smoke possible.

## 3. Site table
| Site | Decides today, how | Jev type | Verdict + reason |
|---|---|---|---|
| Eval judge `eval/run.mjs:104-111` | `claude -p` haiku, 120s timeout, first line PASS/FAIL; model hard-coded. 4 cases use it (`eval/questions.mjs:17,24,220,229`); two are chronology rubrics (Jev weak spot). One recorded miss `eval/README.md:22` ("answer led with directory chatter; value 45s was right"): literal reading, also a weak spot. Fixtures are synthetic, so ADR 0036 does not apply. | `noul` | Fits, not worth it now: 4 cases too few to measure agreement; Haiku already cheap; no key to smoke. |
| Curate extractor `keep` `agent-skills/user-invoked/curate/agents/curate-extractor.md:32-35` | haiku sets `keep:false` only for circumstantial stub `signals:` lines; per batch up to 40000 chars (`bin/feature/curate/sections.mjs:116`); `keep:false` becomes drop `not-durable` (`bin/feature/curate/schema.mjs:14-15,43`). Input is real log text. | `noul` | Best local candidate, spike first. Hosted blocked by ADR 0036. No labelled ground truth exists. |
| Extractor fact/lesson label `curate-extractor.md:45` | haiku labels each claim | `choice` | No: needs line context and multi-claim splitting. |
| Curate drafter/writer per-claim choices (`curate-drafter.md:35-40`, `curate-writer.md`) | four-condition rule test, cross-document coverage, multi-step | none | No: multi-step reasoning. |
| log-stub error filter `bin/feature/log-stub.mjs:117-123` | regex (outage, denied, aborted, Exit code 1); "No LLM, never fails" (`:33`) | none | No: no measured miss. |
| Stub noise `bin/entity/stub.mjs:42-47`, `hasCuratable` `bin/feature/curate/sections.mjs:38-43` | deterministic | none | No: not known to miss. |
| 10-turn log nudge `bin/feature/context-check.mjs:11-24` | counter on a hook hot path | none | No: cross-turn judgement. |
| Rule gating (UserPromptSubmit) | rules always resident | `choice` | No: ruled out by ADR 0037; ADR 0036 blocks sending every prompt to a third party. |
| Guards, git-guard, guard prefilter `bin/entity/guard-match.mjs:30-40`, `bank search` ranking (`bin/feature/search.mjs`, local BM25 + embeddings), validators | deterministic or safety | none | No: Jev is injectable. |
| Correction detection in log-stub (10-18 report row `:49`) | n/a | n/a | Site no longer exists as described: no correction detector in `bin/feature/log-stub.mjs` or `bin/entity/stub.mjs`. |

## 4. Local System One is feasible (probe 2026-11-07)
- ollama 0.40.13, `qwen3.8:latest`, `/api/chat` with `think:false`, `logprobs:true`, `top_logprobs:3`, `num_predict:1`, temperature 0.
- Prompt "Is this message about billing?" on "I was charged twice this month." returned first token `Yes` logprob -0.036, `No` -3.637.
- So P(yes) = softmax over the Yes/No token logprobs gives a `noul`-shaped score on localhost, ADR 0036-compliant.
- Calibration against the 0.7/0.3 bands is unmeasured.
- Endpoint-compatible clones (kev, SemIf-OpenJev) are cited in `docs/reports/2026-10-18-jev.md:36-39`; not verified to run here.

## 5. Why "not yet"
- No measured miss or cost pain at any site.
- Eval judge: clean fit but 4 cases and Haiku-cheap.
- Curate `keep`: the only volume site, but bank text, so hosted Jev is blocked.
- Rule gating: ruled out by ADR 0037.

## 6. How to apply when a reversal condition holds
1. Run spike `feat-local-system-one-agreement-spike` (bank backlog): a script scores yes/no with local logprobs on curate `keep` and eval-judge samples, compares with Haiku verdicts, reports agreement.
   Adopt only at >=90% agreement on Vietnamese-mixed logs (threshold carried from `docs/reports/2026-10-18-jev.md:61`).
2. If adopted, add one `classify(question, state)` helper behind the Jev wire shape (`questions` map, `noul` answer).
   Localhost by default, env timeout override, so hosted Jev can replace the backend later without changing callers.
3. Use thresholds 0.7/0.3.
   Route the middle band to the existing Haiku path, never to a silent default.
4. Hosted Jev only after an ADR 0036 amendment and a set `TYPESAFE_API_KEY`; then live smoke before merge.

## 7. Reversal conditions
- A measured Haiku judge or curate `keep` error rate that matters, or visible run cost: build the local helper.
- ADR 0036 amended plus key set: hosted Jev for the eval judge (non-chronology rubrics only).
- ADR 0037 superseded: rule gating reopens.

## 8. Gaps
- Haiku cost and error rate at each site unmeasured.
- qwen3.8 calibration unmeasured.
- Jev self-consistency cookbooks and SDK install pages not read.
