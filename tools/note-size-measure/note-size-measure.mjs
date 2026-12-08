#!/usr/bin/env node
// Tool: measures bank note sizes and flags oversized notes. Run: node tools/note-size-measure/note-size-measure.mjs [--bank <dir>]. Used by: owner.
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mdsDeep, load, lines } from '../../bin/infra/fs.mjs';
import { BANK } from '../../bin/infra/roots.mjs';
import { cfg } from '../../bin/infra/config.mjs';

const USAGE = 'usage: node tools/note-size-measure/note-size-measure.mjs [--bank <dir>] [--warn-chars <n>]';

const fail = msg => {
  process.stderr.write((msg ? msg + '\n' : '') + USAGE + '\n');
  process.exit(1);
};

function parseArgs(argv) {
  const o = { bank: BANK, warnChars: cfg('knowledge.note_warn_chars') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--bank') o.bank = argv[++i];
    else if (a === '--warn-chars') o.warnChars = Number(argv[++i]);
    else fail('bad arg ' + a);
  }
  if (!o.bank) fail('missing --bank');
  if (!Number.isInteger(o.warnChars) || o.warnChars < 1) fail('bad --warn-chars');
  return { bank: resolve(o.bank), warnChars: o.warnChars };
}

const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))];

function summarize(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return { min: s[0], p50: pct(s, 0.5), p90: pct(s, 0.9), p95: pct(s, 0.95), max: s[s.length - 1] };
}

export function measureNotes(bank, warnChars = cfg('knowledge.note_warn_chars')) {
  const root = join(bank, 'knowledge');
  const files = mdsDeep(root);
  let invalidated = 0, overviews = 0, unreadable = 0;
  const regular = [];
  for (const rel of files) {
    const p = load(join(root, rel));
    if (!p) { unreadable++; continue; }
    if (p.fm?.invalid_at) { invalidated++; continue; }
    if (basename(rel) === 'overview.md') { overviews++; continue; }
    regular.push({ rel, chars: p.raw.length, lines: lines(p.raw) });
  }
  return {
    total: files.length,
    unreadable,
    invalidated,
    live: files.length - unreadable - invalidated,
    overviews,
    regular: regular.length,
    warnChars,
    overWarnChars: regular.filter(r => r.chars > warnChars).length,
    chars: summarize(regular.map(r => r.chars)),
    lines: summarize(regular.map(r => r.lines)),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { bank, warnChars } = parseArgs(process.argv.slice(2));
  process.stdout.write(JSON.stringify(measureNotes(bank, warnChars), null, 2) + '\n');
}
