import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync, renameSync, rmSync, chmodSync, appendFileSync, realpathSync } from 'node:fs';
import { join, basename, dirname, resolve, relative, matchesGlob, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, git, mds, load, load2, clip, OUT_MAX } from './paths.mjs';
import { claimKey, bdir, items, byTaken, itemLine } from './backlog.mjs';
import { logs } from './logs.mjs';
import { recentLine } from './recent.mjs';
import { FM_RE } from './frontmatter.mjs';

// Context budgets: one owner (check and bank import these). OUT_MAX (hard cap) lives in paths.mjs.
export const RULES_MAX = 100, INDEX_MAX = 120, ITEM_WARN = 20, BACKLOG_MAX = 30, OUT_WARN = 9000, OC_WARN = 16000, OC_MAX = 20000, CURATE_AT = 5;
const MIRROR = '.claude/rules/bank/';

const hasPaths = fm => fm && fm.paths && fm.paths.length;

function rulesOf(scope) {
  return mds(join(BANK, 'rules', scope)).map(f => [join('rules', scope, f), load(join(BANK, 'rules', scope, f))]).filter(([, p]) => p);
}
export const plainRules = scope => rulesOf(scope).filter(([, p]) => !hasPaths(p.fm));

// Protocol prints first; global rules only with 'global'.
export const PROTOCOL = new URL('../protocol/protocol.md', import.meta.url);
const BANK_BIN = fileURLToPath(new URL('./bank.mjs', import.meta.url));
export const BANK_REF = fileURLToPath(new URL('../protocol/', import.meta.url)).replace(/\/$/, '');
export const checkProtocolRefs = (rawProto, refDir = BANK_REF) => {
  const bad = [], named = new Set();
  for (const [, ref] of rawProto.matchAll(/\$\{BANK_REF\}\/([a-zA-Z0-9._-]+\.md)/g)) {
    named.add(ref);
    if (!existsSync(join(refDir, ref))) bad.push(`protocol/protocol.md: ref \${BANK_REF}/${ref} missing`);
  }
  // a ref no trigger names is never read
  for (const f of existsSync(refDir) ? readdirSync(refDir) : []) if (f.endsWith('.md') && f !== 'protocol.md' && !named.has(f)) bad.push(`protocol/${f}: not named in protocol.md; add a "Read \${BANK_REF}/${f}" trigger`);
  return bad;
};
export const protocol = () => load2(PROTOCOL).trim().replaceAll('${MEMORY_BANK:-$HOME/bank}', BANK).replaceAll('${BANK_BIN}', BANK_BIN).replaceAll('${BANK_REF}', BANK_REF); // print the resolved path
export function rulesOutput(proj, global = false) {
  const out = [], add = (t, k = 'keep', rel) => out.push({ t, k, rel }); // k: keep | rule | recent | list (shed order: recent, list, then rules by order); keep parts print before rules so a cap never cuts them
  add(protocol() || `bank: protocol.md missing at ${PROTOCOL.pathname}`);
  let backlog = '';
  if (proj) {
    if (existsSync(bdir(proj))) {
      try {
        const me = claimKey();
        const all = items(proj);
        for (const x of all.filter(x => x.owner === me)) { const b = x.body.trim().split('\n').filter(l => !/^\s*- \[x\]/i.test(l)); add(`Claimed by this branch: work/${proj}/backlog/${x.id}.md\n${b.slice(0, ITEM_WARN).join('\n')}${b.length > ITEM_WARN ? '\n… (rest in the file)' : ''}`); }
        const other = all.filter(x => x.owner !== me);
        if (other.length) {
          other.sort(byTaken);
          const ls = other.slice(0, BACKLOG_MAX).map(itemLine);
          if (other.length > BACKLOG_MAX) ls.push(`…${other.length - BACKLOG_MAX} more (backlog list)`);
          backlog = `Backlog (work/${proj}/backlog/, taken first; commands in the protocol):\n` + ls.join('\n');
        }
      } catch { add('backlog: unavailable'); }
    }
    const { real, stubs } = logs(proj);
    if (real.length || stubs) add(`${real.length} session logs not curated${real.length ? ` (oldest ${real[0]})` : ''}${stubs ? `, ${stubs} stubs` : ''} → user can run /curate.` +
      (real.length >= CURATE_AT ?' At a natural pause, ask the user "Run curate now? (y/n)"; run it only on yes, never unprompted' : ''));
  }
  if (global) for (const [rel, p] of plainRules('global')) add(p.body.trim(), 'rule', rel);
  if (proj) for (const [rel, p] of plainRules(proj)) add(p.body.trim(), 'rule', rel);
  if (backlog) add(backlog, 'list');
  try { add(recentLine(), 'recent'); } catch {}
  const join_ = () => out.filter(x => x.t).map(x => x.t).join('\n\n') + '\n';
  // D18 budget: CC hook OUT_WARN; opencode OC_MAX minus the index output, so rules --global + index stays under OC_MAX (check fails there)
  const budget = global ? OC_MAX - Math.min(indexOutput(proj).length, OUT_MAX) : OUT_WARN;
  if (join_().length < budget) return join_();
  for (const k of ['recent', 'list']) { for (const x of out) if (x.k === k) x.t = ''; if (join_().length < budget) return join_(); }
  const rules = out.filter(x => x.k === 'rule');
  for (const x of rules) { x.body = x.t; x.ph = `not loaded (budget): ${join(BANK, x.rel)} - Read it when relevant`; }
  // one pass in rule order: body if it fits, else its placeholder, else collapsed to one line per dir; later rules stay collapsed (reserved room) until decided
  const st = rules.map(() => 'col');
  const apply = () => {
    const by = new Map();
    rules.forEach((x, i) => { x.t = st[i] === 'body' ? x.body : st[i] === 'ph' ? x.ph : ''; if (st[i] === 'col') { const d = dirname(join(BANK, x.rel)); by.set(d, [...(by.get(d) || []), x]); } });
    for (const [d, xs] of by) xs[0].t = `${xs.length} rules not loaded (budget): ${d}/ - Read the ones relevant`;
  };
  for (let i = 0; i < rules.length; i++) for (const k of ['body', 'ph']) { st[i] = k; apply(); if (join_().length < budget) break; st[i] = 'col'; }
  apply();
  return join_();
}

export function mirror(proj) {
  const top = git('rev-parse', '--show-toplevel');
  if (!proj || !top) return;
  const files = rulesOf(proj).filter(([, p]) => hasPaths(p.fm));
  const base = join(top, '.claude', 'rules'), dest = join(base, 'bank'), tmp = join(base, `.bank.tmp-${process.pid}`), old = `${dest}.old-${process.pid}`;
  if (!files.length && !existsSync(dest)) return; // don't create .claude/rules for nothing
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  for (const [path, p] of files) {
    const m = p.raw.match(FM_RE)[0];
    const f = join(tmp, basename(path));
    writeFileSync(f, `${m}<!-- generated from $MEMORY_BANK (${path}); edit there -->\n${p.body}`);
    chmodSync(f, 0o444);
  }
  for (let t = 0; t < 2; t++) { // swap: dest -> old, tmp -> dest, rm old; retry once
    try {
      if (existsSync(dest)) renameSync(dest, old);
      if (files.length) renameSync(tmp, dest);
      break;
    } catch (e) { if (t) console.error(`bank: mirror swap failed: ${e.message}`); }
  }
  rmSync(old, { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true });
  const ex = resolve(process.cwd(), git('rev-parse', '--git-path', 'info/exclude'));
  const cur = existsSync(ex) ? readFileSync(ex, 'utf8') : '';
  if (!cur.split(/\r?\n/).includes(MIRROR)) { mkdirSync(dirname(ex), { recursive: true }); appendFileSync(ex, (cur && !cur.endsWith('\n') ? '\n' : '') + MIRROR + '\n'); }
}

// Lessons matching 'file' relative to repo top. File outside repo matches nothing.
// ponytail: globs use node:path matchesGlob (stable since 22.20, experimental before), not Claude Code's matcher; upgrade: own matcher if they diverge.
export function pathsOutput(proj, file) {
  const top = git('rev-parse', '--show-toplevel'); if (!top || !file) return '';
  let abs = resolve(file); try { abs = realpathSync(abs); } catch {} // git prints the real path (/private/tmp on macOS)
  const rel = relative(top, abs); if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return '';
  const hit = ['global', proj].filter(Boolean).flatMap(rulesOf).filter(([, p]) => hasPaths(p.fm) && [].concat(p.fm.paths).some(g => matchesGlob(rel, g)));
  return hit.map(([path, p]) => `<!-- ${path} -->\n${p.body.trim()}`).join('\n\n') + (hit.length ? '\n' : '');
}

export function indexOutput(proj) {
  const groups = [];
  for (const scope of [...new Set([proj, 'global'].filter(Boolean))]) {
    const items = [];
    for (const f of mds(join(BANK, 'knowledge', scope))) {
      const p = load(join(BANK, 'knowledge', scope, f)); const fm = p && p.fm;
      if (!fm || fm.invalid_at || !fm.summary) continue;
      items.push(clip(`- ${f.slice(0, -3)}: ${fm.summary}`));
    }
    if (items.length) groups.push([scope, items]);
  }
  let all = groups.flatMap(([s, i]) => [`## ${s}`, ...i]);
  // ponytail: collapse is per scope folder (not per topic); upgrade: sub-topic grouping if one folder gets huge.
  if (all.length > INDEX_MAX) all = groups.map(([s, i]) => clip(`- knowledge/${s}: ${i.length} notes (${i.map(x => x.slice(2).split(':')[0]).join(', ')})`));
  if (!all.length) return '';
  // header is exempt from the width clip (carries the real bank path) but counts toward the line cap
  const head = `# INDEX: knowledge notes under ${BANK}/knowledge (search: node "${BANK_BIN}" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "${BANK}/knowledge")`;
  return [head, ...all.slice(0, INDEX_MAX - 1)].join('\n') + '\n';
}
