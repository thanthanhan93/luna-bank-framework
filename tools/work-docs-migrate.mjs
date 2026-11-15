#!/usr/bin/env node
// Classifies every entry of bank work/<p>/docs/ into a manifest (src, class, dest, citers, reason). Read-only except manifest.tsv.
// Usage: node tools/work-docs-migrate.mjs --project <p> --repo <checkout> [--repo-docs yes|no]  (default: yes when <checkout>/docs exists)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK } from '../bin/infra/roots.mjs';

const USAGE = 'node tools/work-docs-migrate.mjs --project <p> --repo <checkout> [--repo-docs yes|no]';
const TYPE_RE = /-(plan|proposal|spec|report|design|eval|audit)$/;
const PROPOSAL_TYPES = ['proposal', 'design', 'spec'];
const WORK_DIR = 'work-docs-cleanup';
const REPO_SCAN = ['docs', 'protocol', 'agent-skills', 'agents'], BANK_SCAN = ['knowledge', 'rules', 'skills'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'graphify-out']);

const stemOf = name => name.split('.')[0].replace(TYPE_RE, '');
const typeOf = name => name.split('.')[0].match(TYPE_RE)?.[1] || 'other';
const dateOf = name => name.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';

// True when text cites file: bare basename not inside a longer name (`x-plan.md.txt`, `y-x-plan.md`); a `work/<p>/docs/<rel>` path ends in the basename, so it matches too.
export function citedIn(text, file) {
  if (!text.includes(file)) return false;
  const esc = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w.-])${esc}(?![\\w-])(?!\\.\\w)`).test(text);
}

// log-name citers -> folder: earliest named log, else null
function sessionOf(logCiters) {
  const named = logCiters.filter(l => !/-stub-/.test(l)).sort();
  if (!named.length) return null;
  const m = named[0].match(/^(\d{4}-\d{2}-\d{2})-\d{4}-(.+?)(?:\.md)?$/);
  return m ? `${m[1]}-${m[2]}` : null;
}

export function classify(file, facts) {
  const { repoCiters = 0, durableCiters = 0, itemCiters = [], planOwners = [], logCiters = [], repoDocs = true, project = '', isDir = false, companion = null } = facts;
  const type = facts.type || typeOf(file), slash = isDir ? '/' : '';
  const into = (id, reason) => ({ class: id, dest: `${id.split(':')[1]}/${file}${slash}`, reason });
  if (PROPOSAL_TYPES.includes(type) || repoCiters > 0 || durableCiters > 0) {
    const dest = `docs/${PROPOSAL_TYPES.includes(type) ? 'proposals' : 'reports'}/${file}${slash}`;
    const reason = PROPOSAL_TYPES.includes(type) ? `type ${type}` : repoCiters > 0 ? 'cited from repo' : 'cited from bank knowledge/rules/skills';
    return repoDocs ? { class: `repo:${dest}`, dest, reason } : { class: `bank:docs/${project}/${dest.slice(5)}`, dest: `docs/${project}/${dest.slice(5)}`, reason };
  }
  if (planOwners.length === 1) return into(`item:${planOwners[0]}`, 'Plan: owner');
  if (itemCiters.length === 1) return into(`item:${itemCiters[0]}`, 'one citing item');
  if (itemCiters.length > 1) return { class: '?', dest: '', reason: `${itemCiters.length} citing items, no single Plan: owner` };
  if (logCiters.length) {
    const s = sessionOf(logCiters);
    if (s) return into(`session:${s}`, 'earliest named citing log');
    return into(`session:${dateOf(file)}${stemOf(file).slice(dateOf(file).length)}`, 'stub logs only: doc slug');
  }
  if (companion) {
    const dir = path.posix.dirname(companion.dest), dest = dir === '.' ? file : `${dir}/${file}`;
    const c = companion.class, cls = /^(repo|bank):/.test(c) ? `${c.split(':')[0]}:${dest}` : c;
    return { class: cls, dest, reason: 'companion of a classified doc' };
  }
  return { class: '?', dest: '', reason: 'no citer' };
}

function walk(dir, out = []) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.isFile()) out.push(p);
  }
  return out;
}
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const corpus = files => files.map(f => ({ name: path.basename(f), text: read(f) }));

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error('bad arg ' + a + '\n' + USAGE);
    o[a.slice(2)] = argv[++i];
  }
  if (!o.project || !o.repo) throw new Error(USAGE);
  if (o['repo-docs'] && !['yes', 'no'].includes(o['repo-docs'])) throw new Error(USAGE);
  return o;
}

export function buildManifest({ bank, project, repo, repoDocs }) {
  const docs = path.join(bank, 'work', project, 'docs');
  const units = fs.readdirSync(docs, { withFileTypes: true })
    .filter(e => !e.name.startsWith('.') && e.name !== WORK_DIR && (e.isFile() || e.isDirectory()))
    .map(e => ({ name: e.name, isDir: e.isDirectory() }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const bd = path.join(bank, 'work', project, 'backlog');
  const items = [...walk(bd)].filter(f => f.endsWith('.md') && !f.endsWith('README.md')).map(f => {
    const rel = path.relative(bd, f), base = path.basename(f, '.md');
    const id = rel.startsWith('done' + path.sep) ? base.replace(/-\d{4}-\d{2}-\d{2}$/, '') : base;
    return { id, text: read(f) };
  });
  const logs = corpus(walk(path.join(bank, 'work', project, 'log')));
  const repoC = corpus(REPO_SCAN.flatMap(d => walk(path.join(repo, d))));
  const bankC = corpus(BANK_SCAN.flatMap(d => walk(path.join(bank, d))));

  const factsOf = u => {
    const planRe = text => text.split('\n').filter(l => /^Plan:/.test(l)).some(l => citedIn(l, u.name));
    const itemHits = items.filter(i => citedIn(i.text, u.name));
    return {
      type: typeOf(u.name), isDir: u.isDir, repoDocs, project,
      repoCiters: repoC.filter(c => citedIn(c.text, u.name)).length,
      durableCiters: bankC.filter(c => citedIn(c.text, u.name)).length,
      itemCiters: [...new Set(itemHits.map(i => i.id))],
      planOwners: [...new Set(items.filter(i => planRe(i.text)).map(i => i.id))],
      logCiters: logs.filter(l => citedIn(l.text, u.name)).map(l => l.name),
    };
  };
  const rows = units.map(u => { const f = factsOf(u); return { u, f, r: classify(u.name, f) }; });
  // rule 5: a non-md entry with no class of its own follows the md doc whose date-slug stem prefixes its name (longest stem)
  const docsOk = rows.filter(x => x.u.name.endsWith('.md') && x.r.class !== '?');
  for (const x of rows) {
    if (x.r.class !== '?' || x.u.name.endsWith('.md')) continue;
    const cands = docsOk.filter(d => x.u.name.startsWith(stemOf(d.u.name) + '-') || x.u.name.startsWith(stemOf(d.u.name) + '.'));
    cands.sort((a, b) => stemOf(b.u.name).length - stemOf(a.u.name).length);
    if (cands[0]) x.r = classify(x.u.name, { ...x.f, companion: cands[0].r });
  }
  const cite = f => [f.itemCiters.length && `items:${f.itemCiters.join('+')}`, f.logCiters.length && `logs:${f.logCiters.length}`, f.repoCiters && `repo:${f.repoCiters}`, f.durableCiters && `bank:${f.durableCiters}`].filter(Boolean).join(' ');
  return ['src\tclass\tdest\tciters\treason',
    ...rows.map(x => [x.u.name, x.r.class, x.r.dest, cite(x.f), x.r.reason].join('\t'))];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const o = parseArgs(process.argv.slice(2));
    const repo = path.resolve(o.repo);
    const repoDocs = o['repo-docs'] ? o['repo-docs'] === 'yes' : fs.existsSync(path.join(repo, 'docs'));
    const lines = buildManifest({ bank: BANK, project: o.project, repo, repoDocs });
    const out = path.join(BANK, 'work', o.project, 'docs', WORK_DIR, 'manifest.tsv');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, lines.join('\n') + '\n');
    const counts = {};
    for (const l of lines.slice(1)) { const c = l.split('\t')[1].split(':')[0]; counts[c] = (counts[c] || 0) + 1; }
    console.log(`${out}: ${lines.length - 1} rows ${JSON.stringify(counts)}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
