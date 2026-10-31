// Session-start context output (rules, index, glossary, protocol) and its budgets. Used by: bin/bank.mjs `context`, bin/check.mjs.
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, OUT_MAX } from './infra/roots.mjs';
import { mds, dirs, load, load2, clip } from './infra/fs.mjs';
import { SKILL_DESC_MAX, SKILLS_DIR } from './paths.mjs';
import { claimKey, bdir, items, byTaken, itemLine, itemRel, bdirRel } from './entity/backlog.mjs';
import { logs } from './logs.mjs';
import { recentLine } from './recent.mjs';

// Context budgets: one owner (check and bank import these). OUT_MAX (hard cap) lives in infra/roots.mjs; RULES_MAX (check-only) lives in bin/check.mjs.
export const INDEX_MAX = 120, SKILLS_MAX = 40, OUT_WARN = 9000, OC_MAX = 28000;
const ITEM_WARN = 20, BACKLOG_MAX = 30, CURATE_AT = 5; // internal to rulesOutput

export function rulesOf(scope) {
  return mds(join(BANK, 'rules', scope)).map(f => [join('rules', scope, f), load(join(BANK, 'rules', scope, f))]).filter(([, p]) => p);
}

// Glossary and protocol print from their own commands (`context protocol`, own output cap); global rules only with 'global'.
export const PROTOCOL = new URL('../protocol/protocol.md', import.meta.url);
const GLOSSARY = new URL('../protocol/glossary.md', import.meta.url); // printed at session start (own command, own cap), before the protocol
const BANK_BIN = fileURLToPath(new URL('./bank.mjs', import.meta.url));
const BANK_REF = fileURLToPath(new URL('../protocol/', import.meta.url)).replace(/\/$/, '');
const resolve = t => t.trim().replaceAll('${MEMORY_BANK:-$HOME/bank}', BANK).replaceAll('${BANK_BIN}', BANK_BIN).replaceAll('${BANK_REF}', BANK_REF); // print the resolved path
export const protocol = () => resolve(load2(PROTOCOL));
export const glossary = () => resolve(load2(GLOSSARY));
export const glossaryOutput = () => (glossary() || `bank: glossary.md missing at ${GLOSSARY.pathname}`) + '\n';
export const protocolOutput = () => (protocol() || `bank: protocol.md missing at ${PROTOCOL.pathname}`) + '\n';
export function rulesOutput(proj, global = false) {
  const out = [], add = (t, k = 'keep', rel) => out.push({ t, k, rel }); // k: keep | rule | recent | list (shed order: recent, list, then rules by order); keep parts print before rules so a cap never cuts them
  let backlog = '';
  if (proj) {
    if (existsSync(bdir(proj))) {
      try {
        const me = claimKey();
        const all = items(proj);
        for (const x of all.filter(x => x.owner === me)) { const b = x.body.trim().split('\n').filter(l => !/^\s*- \[x\]/i.test(l)); add(`Claimed by this branch: ${itemRel(proj, x.id)}\n${b.slice(0, ITEM_WARN).join('\n')}${b.length > ITEM_WARN ? '\n… (rest in the file)' : ''}`); }
        const other = all.filter(x => x.owner !== me);
        if (other.length) {
          other.sort(byTaken);
          const ls = other.slice(0, BACKLOG_MAX).map(itemLine);
          if (other.length > BACKLOG_MAX) ls.push(`…${other.length - BACKLOG_MAX} more (backlog list)`);
          backlog = `Backlog (${bdirRel(proj)}, taken first; commands in the protocol):\n` + ls.join('\n');
        }
      } catch { add('backlog: unavailable'); }
    }
    const { real, stubs } = logs(proj);
    if (real.length || stubs) add(`${real.length} session logs not curated${real.length ? ` (oldest ${real[0]})` : ''}${stubs ? `, ${stubs} stubs` : ''} → user can run /curate.` +
      (real.length >= CURATE_AT ?' At a natural pause, ask the user "Run curate now? (y/n)"; run it only on yes, never unprompted' : ''));
  }
  if (global) for (const [rel, p] of rulesOf('global')) add(p.body.trim(), 'rule', rel);
  if (proj) for (const [rel, p] of rulesOf(proj)) add(p.body.trim(), 'rule', rel);
  if (backlog) add(backlog, 'list');
  try { add(recentLine(), 'recent'); } catch {}
  const HEAD = '# Bank rules & work (loaded at session start)';
  const join_ = () => { const b = out.filter(x => x.t).map(x => x.t).join('\n\n'); return b ? `${HEAD}\n\n${b}\n` : '\n'; };
  // D18 budget: CC hook OUT_WARN (protocol has its own hook); opencode OC_MAX minus the index, skills, protocol and glossary outputs (each capped at OUT_MAX), so glossary + protocol + rules --global + index + skills stays under OC_MAX (check fails there)
  const budget = global ? OC_MAX - Math.min(indexOutput(proj).length, OUT_MAX) - Math.min(skillsOutput(proj).length, OUT_MAX) - Math.min(protocolOutput().length, OUT_MAX) - Math.min(glossaryOutput().length, OUT_MAX) : OUT_WARN;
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

// Project skills only (global skills are linked into the skills dir). Only the description is clipped; the absolute path stays whole.
export function skillsOutput(proj) {
  if (!proj) return '';
  const root = join(BANK, SKILLS_DIR, proj), items = [];
  for (const name of dirs(root).sort()) {
    const file = join(root, name, 'SKILL.md'), p = existsSync(file) ? load(file) : null;
    if (!p || !p.fm || !p.fm.description) continue;
    items.push(`- ${name}: ${clip(String(p.fm.description), SKILL_DESC_MAX)} (${file})`);
  }
  if (!items.length) return '';
  const head = `# SKILLS: project skills under ${BANK}/${SKILLS_DIR}/${proj} (read the SKILL.md when a trigger matches)`;
  // head + shown (+ overflow line) stay within SKILLS_MAX lines and under OUT_WARN chars, so cap() never cuts a line
  const more = n => `- (+${n} more not listed)`, size = ls => ls.join('\n').length + 1;
  let shown = items.length > SKILLS_MAX - 1 ? items.slice(0, SKILLS_MAX - 2) : items;
  while (shown.length && size([head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])]) >= OUT_WARN) shown = shown.slice(0, -1);
  return [head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])].join('\n') + '\n';
}
