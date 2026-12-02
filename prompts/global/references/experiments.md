# Experiments

Read before comparing options that a metric can settle (prompt eval A/B, tuning, a benchmark of variants).
Decide the rest by judgment; fix a correctness defect without a comparison.
Goal: find better methods in the least time, and keep small consistent gains.

## Terms

These terms hold only in this file.

- **Arm:** one option under test. **Control:** the arm others are compared with. **Split test:** a comparison of arms with a control.
- **Arm family:** the arms queued together to test one idea; fix its members before its first score.
- **Run:** one execution of an arm. **Exposure:** how far a run has gone (steps, data, time). **Full length:** the exposure where arms are judged.
- **Fast split test:** the control's run takes about an hour or less; each run goes to full length with no looks.
- **Slow split test:** the control's run takes longer; it takes **looks**, scores during a run at fixed exposures.
- **Unit:** one scored item (one eval case). **Cluster:** the smallest group of units independent of all units outside it. **Subset:** a pre-fixed group of units. **Pooled gain:** the gain over all units.
- **SE (standard error):** the uncertainty of an arm's gain over its control. **Guard metric:** a metric that must not lose more than its allowed loss.
- **K:** the maximum number of judgments allowed against one control.

## Campaign

- Start arms only when the owner asks to raise a metric, compare options by running them, or run named experiments; otherwise list the split test as a next step.
- For a request that names its arms, start only those arms as one arm family, judge them, apply Ship, and stop.
- Otherwise, until the owner ends the campaign: choose the next arm family yourself, rank the queue by plausible gain per device-hour, and fill freed devices without waiting.
- Start an arm only while judgments made plus arms running are below K; once K is spent and those arms are judged, apply Ship and end.

## Fix before the first arm

- The decision metric (it picks the winner), each guard metric with its allowed loss, and the minimum gain worth catching.
- Full length; in a slow split test, the look schedule.
- The subsets and each one's cluster; a subset needs at least 20 clusters, smaller ones only inform.
- K, and the option kept when no arm passes (default: the control).
- For all arms alike: unit exclusion rules, the failed-unit score, and the retry rule for infrastructure errors (timeout, model error).
- The estimated device-hours or spend and finish time; report both to the owner before the first arm.

Change these only to fix a defect or on the owner's order; then rescore every arm from stored outputs.
A metric or subset chosen after seeing results only informs.

## Harness

- The control differs from each arm only in the tested factor: same start state, settings, seed policy, data, units, model and budget.
- Validate each new or changed harness (the code that runs and scores arms) before trusting it:
  - the control reproduces its reference result;
  - a null change (one that should change nothing) gives a gain within ±2 SE;
  - a planted effect (a deliberate known change) shows up;
  - no arm reads data it would not have at decision time in real use.
- Trust a scorer (script or judge model) only after it ranks known-good units above known-bad ones.
- Store the harness, its frozen inputs, the campaign state and each unit's output on persistent disk, not in a temporary folder.
- Run cheap stages first (offline checks, then a cheaper model or subset, then the target); a cheap-stage pass stays a candidate until it repeats on the target.

## Failed units and stops

- A unit fails if it crashes, times out, or gives empty or degenerate output; give it the pre-fixed failure score.
- Never drop a unit because one arm failed it; report failed counts per arm.
- Stop an arm early only when a new control ships, when it crashes or diverges, or, in a slow split test, when it trails its control by ≥ 2 SE at two consecutive looks from 0.3 of full length onward.
- A look can only stop an arm, never declare a win: each extra look is another chance for a null arm to pass.

## Standard error

- SE² = SE_boot² + σ² · (1/r_a + 1/r_c), with r_a and r_c the run counts of arm and control.
- SE_boot: a bootstrap (resampling with replacement) over clusters, paired when arms score the same units.
- σ: the run-to-run SD (standard deviation) at the judged exposure, pooled over all repeats of the same setup.
  Use σ = 0 only after rerunning sample units gives identical outputs.
- When runs vary and no repeats exist to estimate σ, use SE_boot alone and give at most "likely".
- Size arms so a real minimum gain satisfies minimum gain ≥ (b + 1.05) · SE; when more units or runs cannot reach it, say so.

## Judge

- Compute every label, stop and ship decision with a script that applies these rules, and show its output.
- If an arm's output equals its control's, fix and rerun it before judging, unless a trace shows the factor is wired but never triggers.
- Judge each arm once per data set (its fixed units and runs).
- **Proven** only if all hold:
  - the pooled gain is > b · SE, with pass bar b = Φ⁻¹(1 − 0.09/K) (Φ⁻¹: the standard normal quantile);
  - each guard's observed loss is ≤ its allowed loss;
  - no subset with ≥ 20 clusters loses more than 2.5 of its own SE.
- **Likely** if the guard and subset rules hold and the pooled gain is > 1 SE.
- Claim parity or "no regression" only when the paired CI (confidence interval) lies inside a margin fixed before the test; otherwise report "not resolved".

## Ship

- Once every arm of an arm family is judged, ship its proven arm with the highest pooled gain; if none is proven, ship its likely arm with the highest gain and list its gains, SEs, guard results and judgment count.
- The shipped arm becomes the new control, with a fresh K.
- Measure guards against the campaign's first control, so losses cannot stack.
- After every 5 ships that were not proven, judge the current control against the first control; if its pooled gain is not > 1.34 SE, return to the last control that was proven or passed this check.

## Report

- Write all runs to one table in a file, at matched exposure, with every metric, each config diff, and each stopped run's status.
- In the message, show the control, the top arms on the decision metric with their guard status, the file path, and beside each win the count of arms tried.
