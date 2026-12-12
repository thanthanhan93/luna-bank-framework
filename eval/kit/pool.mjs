// Bounded-concurrency worker pool with cost cap and shared eval CLI arg parser. Used by: eval/methods/probe/probe.mjs, eval/methods/trigger/trigger.mjs.

export function parseArgs(argv = [], defaults = {}) {
  const valueOf = (name, fallback) => {
    const idx = argv.indexOf(`--${name}`);
    if (idx < 0) return fallback;
    const next = argv[idx + 1];
    return next !== undefined && !next.startsWith('--') ? next : fallback;
  };

  const onlyRaw = valueOf('only', '');
  const capRaw = valueOf('cap', defaults.cap ?? null);
  const repeatRaw = Number(valueOf('repeat', defaults.repeat ?? 1));
  const jobsRaw = Number(valueOf('jobs', defaults.jobs ?? 4));

  return {
    old: argv.includes('--old'),
    new: argv.includes('--new'),
    only: onlyRaw ? onlyRaw.split(',').map((s) => s.trim()).filter(Boolean) : null,
    repeat: Number.isFinite(repeatRaw) && repeatRaw > 0 ? Math.floor(repeatRaw) : 1,
    model: valueOf('model', defaults.model ?? 'role-fast'),
    cap: capRaw !== null && capRaw !== undefined && capRaw !== '' ? Number(capRaw) : null,
    dry: argv.includes('--dry'),
    jobs: Number.isFinite(jobsRaw) && jobsRaw > 0 ? Math.floor(jobsRaw) : 4,
    skill: valueOf('skill', defaults.skill ?? null),
    cases: valueOf('cases', defaults.cases ?? null),
    cli: valueOf('cli', defaults.cli ?? null),
    effort: valueOf('effort', defaults.effort ?? null),
  };
}

export async function pool(items, jobs, fn, { cap = null, warn = console.warn } = {}) {
  const list = Array.from(items);
  const results = new Array(list.length);
  if (list.length === 0) return { results, totalCost: 0, stoppedByCap: false, costUnknown: false };

  const workerCount = Math.min(Math.max(1, jobs || 1), list.length);
  let next = 0;
  let knownCost = 0;
  let hasKnownCost = false;
  let costUnknown = false;
  let warnedUnknown = false;
  let stoppedByCap = false;

  const isCapReached = () => cap !== null && cap !== undefined && Number.isFinite(cap) && (!costUnknown || hasKnownCost) && knownCost >= cap;

  async function worker() {
    while (true) {
      if (isCapReached()) {
        stoppedByCap = true;
        return;
      }
      const i = next++;
      if (i >= list.length) return;
      const res = await fn(list[i], i);
      results[i] = res;
      if (res?.costUnknown || typeof res?.cost !== 'number' || !Number.isFinite(res.cost)) {
        costUnknown = true;
        if (!warnedUnknown) {
          warnedUnknown = true;
          warn('warning: cost unknown for one or more samples; skipping cap accounting and excluding unknown samples from totalCost');
        }
      } else {
        hasKnownCost = true;
        knownCost += res.cost;
      }
      if (isCapReached()) stoppedByCap = true;
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  for (let i = 0; i < list.length; i++) {
    if (results[i] === undefined) {
      results[i] = { skipped: true, reason: 'cost cap reached', cost: 0 };
    }
  }

  const totalCost = costUnknown && !hasKnownCost ? null : knownCost;
  return { results, totalCost, stoppedByCap, costUnknown };
}
