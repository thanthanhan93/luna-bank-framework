// Collector for kind `role-map-misses`: one row per miss event in .cache/role-map-misses.jsonl. Used by: bin/feature/audit/collectors.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { isoWeek } from '../../../entity/audit-history.mjs';
import { roleMissLogPath } from '../../../entity/role-map.mjs';

/** @param {string} bank */
function roleMapMissRows(bank) {
  const file = roleMissLogPath(bank);
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    const ms = Date.parse(r?.at);
    if (!Number.isFinite(ms) || typeof r?.handle !== 'string' || !Number.isFinite(r?.waitedMs)) continue;
    out.push({
      kind: 'role-map-misses',
      week: isoWeek(new Date(ms)),
      ts: r.at,
      handle: r.handle,
      waitedMs: r.waitedMs,
      source: typeof r.source === 'string' && r.source ? r.source : null,
    });
  }
  return out;
}

export default {
  kind: 'role-map-misses',
  /** @param {{ bank: string }} ctx */
  collect({ bank }) { return roleMapMissRows(bank); },
};
