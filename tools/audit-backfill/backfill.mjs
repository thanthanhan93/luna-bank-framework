#!/usr/bin/env node
// Audit step-2 backfill (docs/spec/audit/README.md Piece 4): R2 run records and R3 bank items used, from kept Claude Code transcripts and PRs.
// Format owners: run record `bin/entity/run-record.mjs` (id stamp `runStamp` in `bin/entity/run.mjs`), layer folders `LAYERS` in `bin/entity/layers.mjs`, learned skill path `skillRel` in `bin/entity/skill.mjs`.
// tools/ imports bin/infra only (map.test.mjs structure[tools]), so the run id stamp, layer list and `bank search` rule below are copies; backfill.test.mjs checks them against the owners.
import { readFileSync, readdirSync, statSync, existsSync, mkdirSync, appendFileSync, realpathSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { BANK, HOME } from '../../bin/infra/roots.mjs';
import { cfg } from '../../bin/infra/config.mjs';
import { readJson, writeJson } from '../../bin/infra/util.mjs';
import { ghMs } from '../../bin/infra/gh.mjs';

const USAGE = 'node tools/audit-backfill/backfill.mjs [--dry] [--since YYYY-MM-DD] [--root <dir>]';
const ORCH_SLASH = /<command-name>\/(?:luna-bank:)?(?:orchestrate|auto-mode|coordinator)<\/command-name>/;
const ORCH_SKILL = /^(?:luna-bank:)?(?:orchestrate|orchestration|auto-mode|coordinator)$/;
export const LAYER_DIRS = ['rules', 'knowledge', 'skills', 'guards'];
const LIVE_MS = 30 * 6e4; // a transcript written this recently is a live session: its runs and items row wait for a later backfill
const USES = ['read', 'skill', 'search'];
const SEARCH_RE = /\bbank(?:\.mjs)?"?\s+search\b/;
const SKIP_LINE = /^\{"type":"(?:api-request|api-request-blob|api-request-shape|file-history-snapshot)"/;
const TMP_CWD = /^(?:\/private)?\/tmp(?:\/|$)/;
const RUN_FIELDS_UNSEEN = ['item', 'kind', 'steps', 'events', 'verifiedHead', 'accepted'];
const AUDIT_DIR = join(BANK, 'work', 'global', 'audit');
const ITEMS_FILE = join(AUDIT_DIR, 'items-used-backfill.jsonl');

export const runStamp = d => d.toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');
const real = p => { try { return realpathSync(p); } catch { return p; } };
const under = (p, b) => p.startsWith(b + '/') ? p.slice(b.length + 1) : '';

export const itemOfRel = rel => {
  const [l, s, n] = String(rel).split('/');
  return LAYER_DIRS.includes(l) && s && n && s !== '..' && n !== '..' ? `${l}/${s}/${n.replace(/\.md$/, '')}` : '';
};
const bankItemOf = p => {
  let rel = under(p, BANK);
  if (!rel && p.startsWith(join(HOME, '.claude') + '/')) rel = under(real(p), real(BANK));
  return itemOfRel(rel);
};
const skillScopes = () => { try { return readdirSync(join(BANK, 'skills')); } catch { return []; } };
const learnedSkillItem = name => {
  if (typeof name !== 'string' || !/^[\w.-]+$/.test(name)) return '';
  const scope = skillScopes().find(s => existsSync(join(BANK, 'skills', s, name, 'SKILL.md')));
  return scope ? `skills/${scope}/${name}` : '';
};
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => b?.text || '').join('\n') : '';
const bankPath = a => a.replace(/^['"]|['"]$/g, '').replace(/^(?:~|\$\{?HOME\}?)/, HOME).replace(/^\$\{?MEMORY_BANK(?::-[^}\s]*)?\}?/, BANK);
const catPaths = cmd => cmd.split(/[;&|\n]/).flatMap(seg => {
  const t = seg.trim().split(/\s+/);
  return /^(?:cat|head|tail|bat)$/.test(t[0]) ? t.slice(1).map(bankPath).filter(a => a.startsWith(BANK + '/')) : [];
});

const parseArgs = argv => {
  const o = { dry: false, since: '', root: join(cfg('paths.claude_config_dir') || join(HOME, '.claude'), 'projects') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry') o.dry = true;
    else if (argv[i] === '--since' && /^\d{4}-\d{2}-\d{2}$/.test(argv[i + 1] ?? '')) o.since = argv[++i];
    else if (argv[i] === '--root' && argv[i + 1]) o.root = argv[++i];
    else throw new Error(`unknown or incomplete argument ${argv[i]}\n${USAGE}`);
  }
  return o;
};

// cwd basename; a worktree (`<repo>/.worktrees/<branch>`) maps to its repo.
const projectOf = cwd => basename(cwd.includes('/.worktrees/') ? cwd.split('/.worktrees/')[0] : cwd);

const transcripts = (root, sinceMs) => readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).flatMap(d =>
  readdirSync(join(root, d.name)).filter(f => f.endsWith('.jsonl')).map(f => join(root, d.name, f)).filter(f => statSync(f).mtimeMs >= sinceMs));

const isHumanTurn = (o, tx) => o.type === 'user' && !o.isSidechain && !o.isMeta && !o.toolUseResult && (!o.origin || o.origin.kind === 'human') && !/^<(?:task-notification|system-reminder)/.test(tx.trimStart());

// One pass over a main transcript: session facts, orchestrate runs (invocation to next invocation or file end), bank items used.
function scan(file) {
  const S = { session: basename(file, '.jsonl'), cwd: '', first: '', last: '', runs: [], used: new Map() };
  const searchIds = new Set();
  let cur = null, lastHuman = '', prevTs = '', before = '';
  const use = (item, how) => { if (item) (S.used.get(item) ?? S.used.set(item, new Set()).get(item)).add(how); };
  const open = (o, requested) => { if (cur) cur.ended = before; cur = { started: o.timestamp, requested, branch: o.gitBranch || '', models: new Map(), prs: [], ended: o.timestamp }; S.runs.push(cur); };
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line || SKIP_LINE.test(line)) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.isSidechain) continue;
    if (o.cwd && !S.cwd) S.cwd = o.cwd;
    if (o.timestamp && !S.first) S.first = o.timestamp;
    before = prevTs;
    if (o.timestamp) { prevTs = o.timestamp; S.last = o.timestamp; }
    if (cur && o.timestamp) cur.ended = o.timestamp;
    if (o.type === 'pr-link' && cur && o.prNumber) cur.prs.push({ number: o.prNumber, repo: o.prRepository });
    const c = o.message?.content, parts = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
    if (o.type === 'assistant' && cur && o.message?.model && o.message.model !== '<synthetic>') cur.models.set(o.message.model, (cur.models.get(o.message.model) || 0) + 1);
    for (const x of parts) {
      if (x.type === 'text' && o.type === 'user') {
        const tx = String(x.text);
        if (isHumanTurn(o, tx)) { lastHuman = o.timestamp; if (ORCH_SLASH.test(tx)) open(o, o.timestamp); }
      } else if (x.type === 'tool_use') {
        const i = x.input || {};
        if (x.name === 'Read' && typeof i.file_path === 'string') use(bankItemOf(i.file_path), 'read');
        if (x.name === 'Skill') {
          use(learnedSkillItem(i.skill ?? i.name), 'skill');
          if (o.type === 'assistant' && ORCH_SKILL.test(String(i.skill ?? '')) && !(cur && cur.requested === lastHuman)) open(o, lastHuman || o.timestamp);
        }
        if (x.name === 'Bash' && typeof i.command === 'string') {
          for (const p of catPaths(i.command)) use(bankItemOf(p), 'read');
          if (SEARCH_RE.test(i.command)) searchIds.add(x.id);
        }
      } else if (x.type === 'tool_result' && searchIds.has(x.tool_use_id)) {
        for (const l of textOf(x.content).split('\n')) if (l.includes('\t')) use(itemOfRel(l.split('\t')[0]), 'search');
      }
    }
  }
  return S;
}

const prInfo = (() => {
  const memo = new Map();
  return (repo, number) => {
    const k = `${repo}#${number}`;
    if (!memo.has(k)) {
      let j = null;
      try { j = JSON.parse(execFileSync('gh', ['pr', 'view', String(number), ...(repo ? ['--repo', repo] : []), '--json', 'state,mergedAt,headRefOid'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: ghMs() })); } catch { /* fail-open: PR fields stay missing */ }
      memo.set(k, j);
    }
    return memo.get(k);
  };
})();

const mode = m => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

function runRecord(S, r, pr) {
  const branch = r.branch && r.branch !== 'HEAD' ? r.branch : null;
  const merged = pr?.state === 'MERGED';
  const rec = {
    run: '', item: null, branch, kind: null, model: mode(r.models), platform: 'claude', session: S.session,
    requested: r.requested, started: r.started, steps: [], events: [], ended: r.ended, verifiedHead: '',
    head: merged ? pr.headRefOid : '', pr: r.prs[0]?.number ?? null, accepted: null, backfilled: true,
    ...(merged ? { mergedAt: pr.mergedAt } : {}),
  };
  rec.missing = [...RUN_FIELDS_UNSEEN, ...(branch ? [] : ['branch']), ...(rec.model ? [] : ['model']), ...(rec.pr === null ? ['pr'] : []), ...(rec.head ? [] : ['head'])];
  return rec;
}

const runKey = r => `${r.session}|${r.started}`;
const existingRunKeys = () => {
  const keys = new Set(), ids = new Set();
  const work = join(BANK, 'work');
  for (const p of existsSync(work) ? readdirSync(work) : []) {
    const dir = join(work, p, 'runs');
    for (const f of existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')) : []) {
      ids.add(`${p}/${f.slice(0, -5)}`);
      try { const r = readJson(join(dir, f)); if (r.backfilled) keys.add(runKey(r)); } catch { /* unreadable record: not a key */ }
    }
  }
  return { keys, ids };
};
const existingItemSessions = () => new Set(existsSync(ITEMS_FILE) ? readFileSync(ITEMS_FILE, 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l).session]; } catch { return []; } }) : []);

export function backfill(argv, now = Date.now()) {
  const o = parseArgs(argv), sinceMs = o.since ? Date.parse(o.since) : 0;
  const bankWork = join(BANK, 'work');
  const have = existingRunKeys(), haveItems = existingItemSessions();
  const n = { live: 0, transcripts: 0, runs: 0, runsNew: 0, runsNoProject: 0, rows: 0, rowsNew: 0 };
  const rows = [];
  for (const f of transcripts(o.root, sinceMs)) {
    const S = scan(f);
    if (S.last && now - Date.parse(S.last) < LIVE_MS) { n.live++; continue; }
    if (!S.cwd || TMP_CWD.test(S.cwd) || !S.first) continue;
    const proj = projectOf(S.cwd);
    if (!existsSync(join(bankWork, proj))) { n.runsNoProject += S.runs.length; continue; }
    n.transcripts++;
    for (const r of S.runs.filter(r => Date.parse(r.started) >= sinceMs)) {
      n.runs++;
      if (have.keys.has(`${S.session}|${r.started}`)) continue;
      n.runsNew++;
      if (o.dry) continue;
      const rec = runRecord(S, r, r.prs[0] ? prInfo(r.prs[0].repo, r.prs[0].number) : null);
      const base = `${runStamp(new Date(r.started))}-${(rec.branch || 'run').replace(/[^\w.-]+/g, '-')}`;
      let id = base;
      for (let k = 2; have.ids.has(`${proj}/${id}`); k++) id = `${base}-${k}`;
      have.ids.add(`${proj}/${id}`); have.keys.add(runKey(rec));
      writeJson(join(bankWork, proj, 'runs', `${id}.json`), { ...rec, run: id });
    }
    if (S.used.size && Date.parse(S.first) >= sinceMs) {
      n.rows++;
      if (haveItems.has(S.session)) continue;
      n.rowsNew++;
      haveItems.add(S.session);
      rows.push({ session: S.session, project: proj, at: S.first, items: [...S.used].sort(([a], [b]) => a < b ? -1 : 1).map(([item, u]) => ({ item, uses: USES.filter(x => u.has(x)) })) });
    }
  }
  if (!o.dry && rows.length) { mkdirSync(dirname(ITEMS_FILE), { recursive: true }); appendFileSync(ITEMS_FILE, rows.map(r => JSON.stringify(r) + '\n').join('')); }
  return n;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const n = backfill(process.argv.slice(2));
    console.log(`transcripts ${n.transcripts}, live skipped ${n.live}; runs seen ${n.runs}, new ${n.runsNew}, skipped without bank project ${n.runsNoProject}; item rows seen ${n.rows}, new ${n.rowsNew}${process.argv.includes('--dry') ? ' (dry: nothing written)' : ''}`);
  } catch (e) { console.error(`audit-backfill: ${e.message}`); process.exit(1); }
}
