#!/usr/bin/env node
// Static session-start cost per surface (Claude Code vs opencode/pi), in bytes and est. Runs bin/bank.mjs as a CLI from a temp git repo named after the project (`context` has no project flag).
import { mkdtempSync, existsSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { size, meanSize, parseIndex, parseSearchHits } from './tokens.mjs';
import { BANK, project as projectOf, mdsDeep } from '../bin/paths.mjs';
import { BANK_MJS, mkRepo, sh, flagFrom } from './repo.mjs';

const sum = parts => ({ bytes: parts.reduce((a, p) => a + p.bytes, 0), est: parts.reduce((a, p) => a + p.est, 0) });
// Whole-file texts of the notes (*.md, nested dirs included) under bank/<dir>; a missing dir is an empty set. Unavoidable path read: no bank command prints whole notes or the global rule files as the agent loads them.
const mdTexts = (bank, dir) => mdsDeep(join(bank, dir)).map(f => readFileSync(join(bank, dir, f), 'utf8'));

export function staticCost({ bank, project, query = 'bank search' }) {
  if (!existsSync(bank)) throw new Error(`eval/cost: no bank at ${bank}`);
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bankcost-')));
  try {
    const repo = mkRepo(join(root, project));
    const bankCmd = (...args) => {
      const r = sh(repo, 'node', [BANK_MJS, ...args], { MEMORY_BANK: bank });
      if (r.status !== 0) throw new Error(`eval/cost: bank ${args.join(' ')} exit ${r.status}: ${r.stderr.trim().slice(0, 200)}`);
      return r.stdout;
    };
    const contextOut = (...args) => bankCmd('context', ...args);
    const glossary = size(contextOut('glossary')), protocol = size(contextOut('protocol')), rules = size(contextOut('rules'));
    const indexOut = contextOut('index'), index = size(indexOut);
    const globalRules = size(mdTexts(bank, 'rules/global').join('')); // Claude Code loads global rules via a symlink, not through `context`
    const claudeCode = { glossary, protocol, rules, index, globalRules }; claudeCode.total = sum(Object.values(claudeCode));
    const opencodePi = { glossary, protocol, rules: size(contextOut('rules', '--global')), index }; opencodePi.total = sum(Object.values(opencodePi));
    const rows = parseIndex(indexOut).filter(e => e.isRow).map(e => e.line + '\n');
    const searchOut = bankCmd('search', ...query.split(/\s+/).filter(Boolean), '--fts-only');
    const searchHitAvg = meanSize(parseSearchHits(searchOut).hits.map(h => h.text + '\n'));
    const noteAvg = meanSize([...new Set([project, 'global'])].flatMap(scope => mdTexts(bank, `knowledge/${scope}`)));
    const bankSha = sh(root, 'git', ['-C', bank, 'rev-parse', '--short', 'HEAD']).stdout.trim() || 'none';
    return { project, bankSha, claudeCode, opencodePi, indexRows: rows.length, indexRowAvg: meanSize(rows), noteAvg, searchHitAvg, search: { query, ...size(searchOut) } };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

function main() {
  const argv = process.argv.slice(2);
  const flag = flagFrom(argv);
  const bank = flag('bank', BANK), project = flag('project', projectOf(process.cwd()));
  const c = staticCost({ bank, project, query: flag('query', 'bank search') });
  if (argv.includes('--json')) { console.log(JSON.stringify(c, null, 1)); return; }
  for (const s of ['claudeCode', 'opencodePi']) {
    console.log(s);
    for (const [k, v] of Object.entries(c[s])) console.log(`  ${k} ${v.bytes} ${v.est}`);
  }
  console.log(`index rows ${c.indexRows}  avg ${c.indexRowAvg.bytes} bytes ${c.indexRowAvg.est} est`);
  console.log(`note avg ${c.noteAvg.bytes} bytes ${c.noteAvg.est} est`);
  console.log(`search hit avg ${c.searchHitAvg.bytes} bytes ${c.searchHitAvg.est} est`);
  console.log(`search "${c.search.query}" ${c.search.bytes} bytes ${c.search.est} est`);
  console.log(`project ${c.project}  bank sha ${c.bankSha}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
