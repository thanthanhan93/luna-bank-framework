#!/usr/bin/env node
// Static session-start cost per surface (Claude Code vs opencode/pi). Spawns bin/bank.mjs as a CLI in a temp git repo; no flag on `context`.
import { mkdtempSync, readdirSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { est } from './tokens.mjs';
import { BANK, project as projectOf } from '../bin/paths.mjs';
import { BANK_MJS, mkRepo } from './repo.mjs';

const size = s => ({ bytes: Buffer.byteLength(s), est: est(s) });
const sum = parts => ({ bytes: parts.reduce((a, p) => a + p.bytes, 0), est: parts.reduce((a, p) => a + p.est, 0) });

const meanSize = texts => { const z = texts.map(size); const m = k => z.length ? Math.round(z.reduce((a, r) => a + r[k], 0) / z.length) : 0; return { bytes: m('bytes'), est: m('est') }; };

export async function staticCost({ bank, project, query = 'bank search' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bankcost-')));
  try {
    const repo = mkRepo(join(root, project));
    const sh = (cmd, args, cwd, env = {}) => spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
    const bk = (...a) => sh('node', [BANK_MJS, ...a], repo, { MEMORY_BANK: bank });
    const ctx = (...a) => bk('context', ...a).stdout;
    const glossary = size(ctx('glossary')), protocol = size(ctx('protocol')), rules = size(ctx('rules'));
    const indexOut = ctx('index'), index = size(indexOut);
    const gdir = join(bank, 'rules/global');
    let g = ''; try { g = readdirSync(gdir).filter(f => f.endsWith('.md')).sort().map(f => readFileSync(join(gdir, f), 'utf8')).join(''); } catch {}
    const globalRules = size(g);
    const claudeCode = { glossary, protocol, rules, index, globalRules }; claudeCode.total = sum(Object.values(claudeCode));
    const opencodePi = { glossary, protocol, rules: size(ctx('rules', '--global')), index }; opencodePi.total = sum(Object.values(opencodePi));
    const rows = indexOut.split('\n').filter(l => l.startsWith('- '));
    const rowSz = rows.map(l => size(l + '\n'));
    const avg = k => rows.length ? Math.round(rowSz.reduce((a, r) => a + r[k], 0) / rows.length) : 0;
    const searchOut = bk('search', ...query.split(/\s+/).filter(Boolean), '--fts-only').stdout;
    const search = size(searchOut);
    const hits = []; // hit = path line + following indented snippet lines; `#` status lines are not hits
    for (const l of searchOut.split('\n')) {
      if (l && !/^\s/.test(l) && !l.startsWith('#')) hits.push([l]);
      else if (l && /^\s/.test(l) && hits.length) hits.at(-1).push(l);
    }
    const searchHitAvg = meanSize(hits.map(h => h.join('\n') + '\n'));
    const noteTexts = [...new Set([project, 'global'])].flatMap(d => {
      const dir = join(bank, 'knowledge', d);
      try { return readdirSync(dir).filter(f => f.endsWith('.md')).sort().map(f => readFileSync(join(dir, f), 'utf8')); } catch { return []; }
    });
    const noteAvg = meanSize(noteTexts);
    const sha = sh('git', ['-C', bank, 'rev-parse', '--short', 'HEAD'], root).stdout.trim() || 'none';
    return { project, branch: 'main', bankSha: sha, claudeCode, opencodePi, indexRows: rows.length, indexRowAvg: { bytes: avg('bytes'), est: avg('est') }, noteAvg, searchHitAvg, search: { query, ...search } };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
  const bank = flag('bank', BANK), project = flag('project', projectOf(process.cwd()));
  const c = await staticCost({ bank, project, query: flag('query', 'bank search') });
  if (argv.includes('--json')) { console.log(JSON.stringify(c, null, 1)); return; }
  for (const s of ['claudeCode', 'opencodePi']) {
    console.log(s);
    for (const [k, v] of Object.entries(c[s])) console.log(`  ${k} ${v.bytes} ${v.est}`);
  }
  console.log(`index rows ${c.indexRows}  avg ${c.indexRowAvg.bytes} bytes ${c.indexRowAvg.est} est`);
  console.log(`note avg ${c.noteAvg.bytes} bytes ${c.noteAvg.est} est`);
  console.log(`search hit avg ${c.searchHitAvg.bytes} bytes ${c.searchHitAvg.est} est`);
  console.log(`search "${c.search.query}" ${c.search.bytes} bytes ${c.search.est} est`);
  console.log(`project ${c.project}  branch ${c.branch}  bank sha ${c.bankSha}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
