// Counts sessions that ran graphify affected/explain/path, per main and subagent transcript, for the LBF-157 before/after measure. Used by: run by hand (node tools/graphify-use-measure.mjs [--days N] [--since ISO] [--projects DIR]).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const since = arg('--since') ? Date.parse(arg('--since')) : Date.now() - Number(arg('--days', 14)) * 864e5;
const root = arg('--projects', join(homedir(), '.claude', 'projects'));
const GRAPHIFY = /(?:^|[\s;&|(])graphify\s+(?:affected|explain|path)\b/;
const NUDGE = 'graphify-search-nudge';

const walk = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
};

const scan = file => {
  let nudgedAt = -1, used = false, usedAfterNudge = false, i = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    i++;
    if (!line) continue;
    if (nudgedAt < 0 && line.includes(NUDGE) && /additionalContext|hook_additional_context|hookSpecificOutput|additional context/i.test(line)) nudgedAt = i;
    if (!line.includes('graphify')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const content = o?.message?.content;
    if (o?.type !== 'assistant' || !Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type === 'tool_use' && c.name === 'Bash' && GRAPHIFY.test(String(c.input?.command ?? ''))) {
        used = true;
        if (nudgedAt >= 0 && i > nudgedAt) usedAfterNudge = true;
      }
    }
  }
  return { used, nudged: nudgedAt >= 0, usedAfterNudge };
};

const tally = { main: { sessions: 0, used: 0, nudged: 0, nudgedUsedAfter: 0 }, subagent: { sessions: 0, used: 0, nudged: 0, nudgedUsedAfter: 0 } };
for (const proj of readdirSync(root)) {
  if (!proj.includes('luna-bank-framework') || proj.startsWith('-private-tmp')) continue;
  for (const f of walk(join(root, proj))) {
    if (statSync(f).mtimeMs < since) continue;
    const t = tally[f.includes('/subagents/') ? 'subagent' : 'main'];
    const r = scan(f);
    t.sessions++;
    if (r.used) t.used++;
    if (r.nudged) { t.nudged++; if (r.usedAfterNudge) t.nudgedUsedAfter++; }
  }
}
console.log(JSON.stringify({ since: new Date(since).toISOString(), ...tally }, null, 1));
