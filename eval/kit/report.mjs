// Case aggregation, flaky detection, summary table, and JSON report writer. Used by: eval/methods/probe/probe.mjs, eval/methods/trigger/trigger.mjs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function summarizeCases(samples = []) {
  const byId = new Map();
  const rowMeta = new Map();

  for (const s of samples) {
    const id = s.id ?? 'unknown';
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        newPass: 0,
        newTotal: 0,
        oldPass: 0,
        oldTotal: 0,
        noControl: false,
        cost: 0,
        skipped: 0,
      });
      rowMeta.set(id, { hasKnownCost: false, hasUnknownCost: false });
    }
    const row = byId.get(id);
    const meta = rowMeta.get(id);
    if (s.costUnknown || typeof s.cost !== 'number' || !Number.isFinite(s.cost)) {
      if (!s.skipped) meta.hasUnknownCost = true;
    } else {
      meta.hasKnownCost = true;
      row.cost += s.cost;
    }
    if (s.skipped) {
      row.skipped += 1;
      continue;
    }
    if (s.noControl) {
      row.noControl = true;
      continue;
    }
    if (s.variant === 'old') {
      row.oldTotal += 1;
      if (s.pass) row.oldPass += 1;
    } else {
      row.newTotal += 1;
      if (s.pass) row.newPass += 1;
    }
  }

  const cases = [];
  let knownTotal = 0;
  let anyKnownCost = false;
  let anyUnknownCost = false;
  for (const row of byId.values()) {
    const meta = rowMeta.get(row.id);
    if (meta.hasKnownCost) {
      anyKnownCost = true;
      knownTotal += row.cost;
    } else if (meta.hasUnknownCost) {
      anyUnknownCost = true;
      row.cost = null;
    }
    const newFlaky = row.newTotal > 1 && row.newPass > 0 && row.newPass < row.newTotal;
    const oldFlaky = row.oldTotal > 1 && row.oldPass > 0 && row.oldPass < row.oldTotal;
    cases.push({
      ...row,
      flaky: newFlaky || oldFlaky,
    });
  }

  const totalCost = !anyKnownCost && anyUnknownCost ? null : knownTotal;
  return { cases, totalCost };
}

export function formatReportTable(summary) {
  const lines = ['id | old | new | cost | flaky'];
  lines.push('---|---|---|---|---');
  for (const c of summary.cases) {
    const oldStr = c.noControl ? 'no control' : (c.oldTotal ? `${c.oldPass}/${c.oldTotal}` : '-');
    const newStr = c.newTotal ? `${c.newPass}/${c.newTotal}` : '-';
    const costStr = typeof c.cost === 'number' ? `$${c.cost.toFixed(4)}` : 'unknown';
    lines.push(`${c.id} | ${oldStr} | ${newStr} | ${costStr} | ${c.flaky ? 'yes' : 'no'}`);
  }
  const totalStr = typeof summary.totalCost === 'number' ? `$${summary.totalCost.toFixed(4)}` : 'unknown';
  lines.push(`total_cost: ${totalStr}`);
  return lines.join('\n');
}

export function writeReport(method, runId, payload, baseDir = '/tmp/eval') {
  const dir = join(baseDir, method, runId);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'report.json');
  writeFileSync(file, JSON.stringify(payload, null, 2));
  return file;
}
