// Session-start context output (rules, works, index, skills, glossary, protocol) and its budgets. Used by: bin/cmd/context.mjs, bin/feature/check.mjs, bin/feature/curate/inputs.mjs.
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, NO_BANK, ROOT, OUT_MAX } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { dirs, load, load2, clip, cap } from '../infra/fs.mjs';
import { SKILLS_DIR, skillsDir, skillFile, skillIndexLine, fullDesc } from '../entity/skill.mjs';
import { rulesOf } from '../entity/rule.mjs';
import { LAYERS } from '../entity/layers.mjs';
import { indexItems } from '../entity/note.mjs';
import { claimKey, bdir, items, byTaken, itemLine, itemRel, bdirRel } from '../entity/backlog.mjs';
import { logs, recentLine } from '../entity/log-list.mjs';

// Context budgets: one owner (check and bank import these). OUT_MAX (hard cap) lives in infra/roots.mjs; RULES_MAX (check-only) lives in bin/feature/check.mjs.
export const INDEX_MAX = 120, SKILLS_MAX = 40, OUT_WARN = 9000, OC_MAX = 28000;
const ITEM_WARN = 20, BACKLOG_MAX = 30, CURATE_AT = 5; // internal to worksOutput

// Glossary and protocol print from their own commands (`context protocol`, own output cap); global rules only with 'global'.
export const PROTOCOL = new URL('../../protocol/protocol.md', import.meta.url);
const GLOSSARY = new URL('../../protocol/glossary.md', import.meta.url); // printed at session start (own command, own cap), before the protocol
const BANK_BIN = fileURLToPath(new URL('../bank.mjs', import.meta.url));
const BANK_REF = fileURLToPath(new URL('../../protocol/', import.meta.url)).replace(/\/$/, '');
const resolve = t => t.trim().replaceAll('${MEMORY_BANK:-$HOME/bank}', BANK).replaceAll('${BANK_BIN}', BANK_BIN).replaceAll('${BANK_REF}', BANK_REF); // print the resolved path
export const protocol = () => resolve(load2(PROTOCOL));
export const glossary = () => resolve(load2(GLOSSARY));
export const glossaryOutput = () => (glossary() || `bank: glossary.md missing at ${GLOSSARY.pathname}`) + '\n';
export const protocolOutput = () => (protocol() || `bank: protocol.md missing at ${PROTOCOL.pathname}`) + '\n';
export function rulesOutput(proj, global = false) {
  const out = [];
  if (global) for (const [rel, p] of rulesOf('global')) out.push({ t: p.body.trim(), rel });
  if (proj) for (const [rel, p] of rulesOf(proj)) out.push({ t: p.body.trim(), rel });
  const HEAD = '# Bank rules (loaded at session start)';
  const join_ = () => { const b = out.filter(x => x.t).map(x => x.t).join('\n\n'); return b ? `${HEAD}\n\n${b}\n` : '\n'; };
  // D18 budget: CC hook OUT_WARN (protocol and works have their own hooks); opencode OC_MAX minus the index, skills, protocol, glossary and works outputs (each capped at OUT_MAX), so glossary + protocol + rules --global + works + index + skills stays under OC_MAX (check fails there)
  const budget = global ? OC_MAX - Math.min(indexOutput(proj).length, OUT_MAX) - Math.min(skillsOutput(proj).length, OUT_MAX) - Math.min(protocolOutput().length, OUT_MAX) - Math.min(glossaryOutput().length, OUT_MAX) - Math.min(worksOutput(proj).length, OUT_MAX) : OUT_WARN;
  if (join_().length < budget) return join_();
  const rules = out;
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

// Work state at session start (own hook, own cap, no shed): claimed item(s), curate nudge, backlog list, recent line. Falsy proj: the recent line only.
export function worksOutput(proj) {
  const parts = []; let list = '';
  if (proj) {
    if (existsSync(bdir(proj))) {
      try {
        const me = claimKey();
        const all = items(proj);
        for (const x of all.filter(x => x.owner === me)) { const b = x.body.trim().split('\n').filter(l => !/^\s*- \[x\]/i.test(l)); parts.push(`Claimed by this branch: ${itemRel(proj, x.id)}\n${b.slice(0, ITEM_WARN).join('\n')}${b.length > ITEM_WARN ? '\n… (rest in the file)' : ''}`); }
        const other = all.filter(x => x.owner !== me);
        if (other.length) {
          other.sort(byTaken);
          const ls = other.slice(0, BACKLOG_MAX).map(itemLine);
          if (other.length > BACKLOG_MAX) ls.push(`…${other.length - BACKLOG_MAX} more (backlog list)`);
          list = `Backlog (${bdirRel(proj)}, taken first; commands in the protocol):\n` + ls.join('\n');
        }
      } catch { parts.push('backlog: unavailable'); }
    }
    const { real, stubs } = logs(proj);
    if (real.length || stubs) parts.push(`${real.length} session logs not curated${real.length ? ` (oldest ${real[0]})` : ''}${stubs ? `, ${stubs} stubs` : ''} → user can run /curate.` +
      (real.length >= CURATE_AT ?' At a natural pause, ask the user "Run curate now? (y/n)"; run it only on yes, never unprompted' : ''));
  }
  if (list) parts.push(list);
  try { parts.push(recentLine()); } catch {}
  const b = parts.filter(Boolean).join('\n\n');
  return b ? `# Bank works (loaded at session start)\n\n${b}\n` : '';
}

// Index rows before the cap: scope headers + note rows; the cap (INDEX_MAX lines) also holds the one head line.
export function indexRows(proj) {
  const groups = [];
  for (const scope of [...new Set([proj, 'global'].filter(Boolean))]) {
    const items = indexItems(scope);
    if (items.length) groups.push([scope, items]);
  }
  return { groups, all: groups.flatMap(([s, i]) => [`## ${s}`, ...i]) };
}
export const indexOver = proj => indexRows(proj).all.length > INDEX_MAX - 1; // true: indexOutput collapses to one line per scope

export function indexOutput(proj) {
  const { groups, all: rows } = indexRows(proj);
  let all = rows;
  // ponytail: collapse is per scope folder (not per topic); upgrade: sub-topic grouping if one folder gets huge.
  if (indexOver(proj)) all = groups.map(([s, i]) => clip(`- knowledge/${s}: ${i.length} notes (${i.map(x => x.slice(2).split(':')[0]).join(', ')})`));
  if (!all.length) return '';
  // header is exempt from the width clip (carries the real bank path) but counts toward the line cap
  const head = `# INDEX: knowledge notes under ${BANK}/knowledge (search: node "${BANK_BIN}" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "${BANK}/knowledge")`;
  return [head, ...all].join('\n') + '\n';
}

// Project skills only (global skills are linked into the skills dir). Only the description is clipped; the absolute path stays whole.
export function skillsOutput(proj) {
  if (!proj) return '';
  const root = skillsDir(proj), items = [];
  for (const name of dirs(root).sort()) {
    const file = skillFile(root, name), p = existsSync(file) ? load(file) : null;
    const desc = p && p.fm ? fullDesc(p.raw) : '';
    if (!desc) continue;
    items.push(skillIndexLine(name, desc, file));
  }
  if (!items.length) return '';
  const head = `# SKILLS: project skills under ${BANK}/${SKILLS_DIR}/${proj} (read the SKILL.md when a trigger matches)`;
  // head + shown (+ overflow line) stay within SKILLS_MAX lines and under OUT_WARN chars, so cap() never cuts a line
  const more = n => `- (+${n} more not listed)`, size = ls => ls.join('\n').length + 1;
  let shown = items.length > SKILLS_MAX - 1 ? items.slice(0, SKILLS_MAX - 2) : items;
  while (shown.length && size([head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])]) >= OUT_WARN) shown = shown.slice(0, -1);
  return [head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])].join('\n') + '\n';
}

// `bank context <sub>`: the sub-command dispatch (moved from bin/cmd/context.mjs). Always returns 0: every failure prints and returns 0.
export async function contextMain([sub, ...rest]) {
  if (sub === 'agent') {
    const role = rest[0];
    if (!['extractor', 'writer', 'drafter'].includes(role)) {
      console.error('usage: bank context agent <extractor|writer|drafter>');
      return 0;
    }
    if (!existsSync(BANK)) return 0;
    try {
      const { buildRolePrompt } = await import('./curate/lib.mjs'); // cold flow helper: only the `agent` branch loads it, the hot `context` path imports no cold module
      process.stdout.write(cap(buildRolePrompt(role, ROOT)));
    } catch (e) { console.log(`bank: context agent ${role} failed: ${clip(e.message)}`); }
    return 0;
  }
  if (![...LAYERS.map(l => l.context), 'works', 'glossary', 'protocol'].includes(sub)) {
    console.error('usage: bank context <rules [--global] | works | index | skills | glossary | protocol | agent <role>>');
    return 0;
  }
  if (sub === 'rules' && !existsSync(BANK)) { console.log(NO_BANK); return 0; }
  if ((sub === 'protocol' || sub === 'glossary' || sub === 'works') && !existsSync(BANK)) return 0; // rules prints NO_BANK once; protocol, glossary and works are useless without a bank
  try {
    const p = project();
    if (sub === 'rules') {
      process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
    } else if (sub === 'works') process.stdout.write(cap(worksOutput(p)));
    else if (sub === 'glossary') process.stdout.write(cap(glossaryOutput()));
    else if (sub === 'protocol') process.stdout.write(cap(protocolOutput()));
    else if (sub === 'skills') process.stdout.write(cap(skillsOutput(p)));
    else process.stdout.write(cap(indexOutput(p)));
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
  return 0;
}
