// Claude transcript JSONL reader and file discovery helpers. Used by: tools/session-analysis/session-analysis.mjs, bin/feature/audit-session-cost.mjs, bin/feature/audit-session-telemetry.mjs, bin/feature/hook-latency-live.mjs, bin/feature/live-context-fill.mjs, bin/feature/live-session-cost.mjs.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function readJsonl(file) {
  const out = [];
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    if (!l) continue;
    try { out.push(JSON.parse(l)); } catch {}
  }
  return out;
}

export function resolve(arg, projects) {
  if (arg.endsWith('.jsonl') && existsSync(arg)) return arg;
  for (const d of readdirSync(projects)) {
    const f = join(projects, d, `${arg}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

export function agentFiles(main) {
  const dir = join(dirname(main), basename(main, '.jsonl'), 'subagents');
  const subs = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.jsonl')).map(f => ({ id: f.replace(/^agent-|\.jsonl$/g, ''), file: join(dir, f) })) : [];
  return [{ id: 'MAIN', file: main }, ...subs];
}

export function readMeta(file) {
  const m = file.replace(/\.jsonl$/, '.meta.json');
  try { return JSON.parse(readFileSync(m, 'utf8')); } catch { return null; }
}
