// Extract `bank search` Bash commands from main-session transcripts (not subagents/ dirs).
// Output TSV: project, session, line, date, isSidechain, command, query
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const root = join(process.env.HOME, '.claude/projects');
const skip = /private-tmp|bank-smoke|cache-curate/;
const out = ['project\tsession\tline\tdate\tcommand\tquery'];
for (const p of readdirSync(root)) {
  if (skip.test(p)) continue;
  const dir = join(root, p);
  if (!statSync(dir).isDirectory()) continue;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.jsonl')) continue;
    const lines = readFileSync(join(dir, f), 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (!l.includes('search')) return;
      let o; try { o = JSON.parse(l); } catch { return; }
      if (o.isSidechain) return;
      const c = o.message?.content; if (!Array.isArray(c)) return;
      for (const b of c) {
        if (b.type !== 'tool_use' || b.name !== 'Bash') continue;
        const cmd = String(b.input?.command || '');
        // match `bank search ...` or `bank.mjs search ...`
        for (const m of cmd.matchAll(/\bbank(?:\.mjs)?["']?\s+search\s+([^\n|;&]*)/g)) {
          const q = m[1].trim();
          out.push([p, f.replace('.jsonl', ''), i + 1, (o.timestamp || '').slice(0, 10), cmd.replace(/\s+/g, ' ').slice(0, 300), q.replace(/\t/g, ' ')].join('\t'));
        }
      }
    });
  }
}
console.log(out.join('\n'));
