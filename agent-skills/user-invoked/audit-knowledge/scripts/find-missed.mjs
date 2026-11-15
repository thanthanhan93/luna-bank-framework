// "Missed" moments: main-session Read of a live knowledge note with no `bank search` earlier in the session.
// Prints one row per (session, note), with the last user text before the Read as context, sampled by fixed seed.
// usage: node find-missed.mjs live-notes.txt N seed
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
if (!process.argv[2] || process.argv[2] === '--help') { console.error('usage: node find-missed.mjs live-notes.txt [N] [seed]'); process.exit(2); }
const [liveFile, N = 12, seed = 7] = process.argv.slice(2);
const live = new Set(readFileSync(liveFile, 'utf8').split('\n').filter(Boolean));
const root = join(process.env.HOME, '.claude/projects'), KN = join(process.env.MEMORY_BANK || join(process.env.HOME, 'bank'), 'knowledge') + '/'; const skip = /private-tmp|bank-smoke|cache-curate/;
const rows = [];
for (const p of readdirSync(root)) {
  if (skip.test(p) || !statSync(join(root, p)).isDirectory()) continue;
  for (const f of readdirSync(join(root, p))) {
    if (!f.endsWith('.jsonl')) continue;
    let searched = false, lastUser = '', seenNote = new Set();
    readFileSync(join(root, p, f), 'utf8').split('\n').forEach((l, i) => {
      let o; try { o = JSON.parse(l); } catch { return; }
      if (o.isSidechain) return;
      const c = o.message?.content;
      if (o.type === 'user') {
        const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b.type === 'text').map(b => b.text).join(' ') : '';
        if (t && !/^<(command|local-command|system)/.test(t.trim()) && !t.includes('<system-reminder>')) lastUser = t.replace(/\s+/g, ' ').slice(0, 220);
        return;
      }
      if (!Array.isArray(c)) return;
      for (const b of c) {
        if (b.type !== 'tool_use') continue;
        if (b.name === 'Bash' && /\bbank(\.mjs)?["']?\s+search\b/.test(b.input?.command || '')) searched = true;
        if (b.name !== 'Read') continue;
        const fp = String(b.input?.file_path || ''), m = fp.startsWith(KN) && fp.endsWith('.md') ? [fp, fp.slice(KN.length)] : null;
        if (!m || !live.has(m[1]) || seenNote.has(m[1])) continue;
        seenNote.add(m[1]);
        if (!searched && !/skills\/curate|do not curate|curate-extractor|curate-writer/.test(lastUser)) rows.push({ project: p.replace(/^.*?-(workspace|workflow)-/, ''), session: f.replace('.jsonl', ''), line: i + 1, date: (o.timestamp || '').slice(0, 10), note: m[1], ctx: lastUser.replace(/\t/g, ' ') });
      }
    });
  }
}
let s = Number(seed) >>> 0; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// one row per note (distinct needs), shuffle, prefer project spread
const byNote = new Map(); for (const r of rows) if (!byNote.has(r.note)) byNote.set(r.note, r);
const l = [...byNote.values()]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
const pick = []; const projs = new Set();
for (const r of l) if (pick.length < N && !projs.has(r.project)) { pick.push(r); projs.add(r.project); }
for (const r of l) if (pick.length < N && !pick.includes(r)) pick.push(r);
console.error(`missed reads=${rows.length} distinct notes=${byNote.size} projects=${new Set(rows.map(r => r.project)).size} picked=${pick.length}`);
console.log('project\tsession\tline\tdate\tnote\tctx');
for (const r of pick) console.log([r.project, r.session, r.line, r.date, r.note, r.ctx].join('\t'));
