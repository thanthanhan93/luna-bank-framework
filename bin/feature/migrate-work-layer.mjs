// Work-layer migration (slice 6): pure-read planMigration(), formatReport() dry-run text, migrateMain() flags; one-off, cold. Used by: bin/cmd/migrate-work-layer.mjs
import { join } from 'node:path';
import { homedir } from 'node:os';
import { BANK, ROOT } from '../infra/roots.mjs';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirs, mds } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { project, git, worktrees } from '../infra/git.mjs';
import { today } from '../infra/time.mjs';
import { isProjectName } from '../entity/project.mjs';
import { KINDS, items, itemPath, isOpen, doneChecker, okId, bdir, claimPath, linkOf } from '../entity/backlog.mjs';

const USAGE = 'usage: bank migrate-work-layer [--apply] [--repos <dir>] [--wayfinder <dir>] [--map-project <p>]';
const SECTIONS = ['kind-needed', 'handoff-unmapped', 'map-item-missing', 'ticket-resolution-added', 'link-backfill'];

// Id prefixes that name a kind other than themselves (proposal 240: `discuss-` is a decision); the one owner of the alias table.
const PREFIX_ALIAS = { discuss: 'decision' };
const PREFIX_KIND = new Map([...KINDS.filter(k => k !== 'decision').map(k => [k, k]), ...Object.entries(PREFIX_ALIAS)]);

// id -> kind from its leading `<prefix>-<rest>`; null when the prefix is not a mapped one.
export function kindFromPrefix(id) {
  const m = /^([a-z0-9]+)-(.+)$/.exec(id || '');
  return (m && PREFIX_KIND.get(m[1])) || null;
}

const emptyPlan = () => ({ kindNeeded: [], itemEdits: [], handoffActions: [], handoffUnmapped: [], linkBackfill: [], linkUnresolved: [], mapItemMissing: [], ticketNeeds: [] });

// Handoff docs by bank-relative path: the proposal 118-124 table as data (the one owner here). fold: into `item`'s `## Notes` (item open); drop: item is done; move: no item, to `dest`.
const HANDOFF_TABLE = {
  'work/cds-morpheus/handoff/master.md': { action: 'fold', item: 'spec-cds-3730-v2-reps-estimate' },
  'work/morpheus-jobs/handoff/curate-missed-log-scope-recheck.md': { action: 'fold', item: 'curate-missed-log-scope-recheck-morpheus-jobs-log-a-b-gate-s' },
  'work/luna-bank-framework/handoff/main.md': { action: 'drop', item: 'feat-guard-engine-v2' },
  'work/luna-bank-framework/handoff/fix-paths-inject-routes-1106.md': { action: 'drop', item: 'fix-fix-paths-inject-routes' },
  'work/hermes-agent/handoff/main.md': { action: 'move', dest: () => `work/hermes-agent/docs/${today()}-project-orientation-design.md` },
};

const HANDOFF_LINE = /^Handoff:[ \t]*(\S*)/;
const SLICE_LINE = /^Slice:[ \t]*(\S*)/;
const textLines = text => (text || '').split(/\r?\n/);
const hasHandoffLine = text => textLines(text).some(l => HANDOFF_LINE.test(l));

// Path of the first column-0 `Handoff:` line anywhere in the file; null for no line or an empty value.
export function handoffTarget(text) {
  for (const l of textLines(text)) {
    const m = HANDOFF_LINE.exec(l);
    if (m) return m[1] || null;
  }
  return null;
}

const readText = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Link backfill (seam `link file`): fills linkBackfill/linkUnresolved from `git worktree list` of `<repos>/<proj>`. Git runs only there, never in the bank.
function planLinks(plan, repos) {
  for (const proj of plan.projects) {
    let ents; try { ents = readdirSync(bdir(proj)); } catch { ents = []; }
    const repo = join(repos, proj), gitCache = {};
    for (const f of ents.filter(f => f.endsWith('.claim')).sort()) {
      const id = f.slice(0, -6), link = linkOf(proj, id);
      if (!link || (link.checkout && link.linked)) continue;
      const bad = reason => plan.linkUnresolved.push({ proj, id, reason });
      if (!existsSync(join(bdir(proj), `${id}.md`))) { bad('no open item'); continue; }
      if (!existsSync(repo)) { bad(`repo missing: ${repo}`); continue; }
      if (!('v' in gitCache)) { const common = git('rev-parse', '--path-format=absolute', '--git-common-dir', { cwd: repo }); gitCache.v = { common, wts: common ? worktrees(common) : null }; }
      const { common, wts } = gitCache.v;
      if (!wts) { bad(`git failed in ${repo}`); continue; }
      if (!wts.some(w => w.branch === link.branch)) { bad(`no worktree on branch ${link.branch}`); continue; }
      const validLinked = link.linked && !Number.isNaN(Date.parse(link.linked));
      plan.linkBackfill.push({ proj, id, branch: link.branch, checkout: link.checkout || common, linked: validLinked ? link.linked : statSync(claimPath(proj, id)).mtime.toISOString() });
    }
  }
  plan.linkBackfill.sort((a, b) => byKey(`${a.proj}/${a.id}`, `${b.proj}/${b.id}`));
  plan.linkUnresolved.sort((a, b) => byKey(`${a.proj}/${a.id}`, `${b.proj}/${b.id}`));
}

// Map item lines (owner: bank rule wayfinder-maps-in-repo-docs): plain `- Item: <id>`, else the legacy `- Backlog item: \`<id>\``.
const ITEM_LINE = /^- Item: ([a-z0-9-]+)$/;
const LEGACY_ITEM_LINE = /^- Backlog item: `([a-z0-9-]+)`/;
const RESOLVED = new Set(['closed', 'resolved', 'superseded']);
const hasResolution = text => textLines(text).some(l => l.startsWith('## Resolution'));

// Text of the `## Out of scope` section: from that heading to the next `## ` heading.
function outOfScope(text) {
  const out = []; let on = false;
  for (const l of textLines(text)) {
    if (l.startsWith('## ')) on = l.startsWith('## Out of scope');
    else if (on) out.push(l);
  }
  return out.join('\n');
}

// Wayfinder maps (read-only): fills mapItemMissing and ticketNeeds from `<wayfinder>/<topic>/map.md` and its tickets.
function planMaps(plan, wayfinder, mapProject) {
  const done = doneChecker(mapProject);
  for (const topic of dirs(wayfinder).sort()) {
    const dir = join(wayfinder, topic);
    if (!existsSync(join(dir, 'map.md'))) continue;
    const mapText = readText(join(dir, 'map.md')), ls = textLines(mapText);
    const id = (ls.map(l => ITEM_LINE.exec(l)).find(Boolean) || ls.map(l => LEGACY_ITEM_LINE.exec(l)).find(Boolean) || [])[1];
    let missing = false;
    if (!id) { plan.mapItemMissing.push({ map: topic, item: '-', reason: 'no Item line' }); missing = true; }
    else if (!isOpen(mapProject, id) && !done(id)) { plan.mapItemMissing.push({ map: topic, item: id, reason: `item ${id} not in open or done backlog` }); missing = true; }
    const skip = outOfScope(mapText);
    const tickets = [...mds(dir).filter(f => f !== 'map.md').map(f => [f, join(dir, f)]), ...mds(join(dir, 'tickets')).map(f => [f, join(dir, 'tickets', f)])];
    for (const [name, file] of tickets) {
      const text = readText(file), status = parse(text).fm?.status;
      if (hasResolution(text)) continue;
      if (RESOLVED.has(status)) plan.ticketNeeds.push({ ticket: `${topic}/${name}`, need: 'resolution', status });
      else if (missing && !skip.includes(`](${name})`)) plan.ticketNeeds.push({ ticket: `${topic}/${name}`, need: 'user decision' });
    }
  }
  plan.mapItemMissing.sort((a, b) => byKey(a.map, b.map));
  plan.ticketNeeds.sort((a, b) => byKey(a.ticket, b.ticket));
}

// Read-only. Fills every Plan field.
export function planMigration({ repos, wayfinder, mapProject } = {}) {
  const plan = emptyPlan();
  plan.projects = dirs(join(BANK, 'work')).filter(isProjectName);
  plan.doneWithHandoff = 0;
  const folds = new Map(); // `proj/id` -> [docRel]
  for (const proj of plan.projects) {
    for (const f of mds(join(BANK, 'work', proj, 'handoff'))) {
      const doc = `work/${proj}/handoff/${f}`, row = HANDOFF_TABLE[doc];
      if (!row) { plan.handoffUnmapped.push({ key: doc, reason: 'doc not in table' }); continue; }
      const act = { doc, action: row.action };
      if (row.item) act.item = row.item;
      if (row.dest) act.dest = row.dest();
      plan.handoffActions.push(act);
      if (row.action === 'fold' && isOpen(proj, row.item)) folds.set(`${proj}/${row.item}`, [...(folds.get(`${proj}/${row.item}`) || []), doc]);
    }
    const done = doneChecker(proj);
    for (const f of mds(join(BANK, 'work', proj, 'backlog', 'done'))) {
      if (handoffTarget(readText(join(BANK, 'work', proj, 'backlog', 'done', f)))) plan.doneWithHandoff++;
    }
    for (const it of items(proj, { states: false })) {
      const text = readText(itemPath(proj, it.id)), edit = { proj, id: it.id, kind: '', stripHandoff: false, sliceToParent: false, sliceKept: false, notes: folds.get(`${proj}/${it.id}`) || [] };
      if (!it.kind) {
        edit.kind = kindFromPrefix(it.id) || '';
        if (!edit.kind) plan.kindNeeded.push({ proj, id: it.id, proposed: null });
      }
      const target = handoffTarget(text);
      if (target) {
        if (edit.notes.includes(target)) edit.stripHandoff = true;
        else plan.handoffUnmapped.push({ key: `${proj}/${it.id}`, reason: `handoff target ${target} not folded into this item (pointer kept)` });
      } else if (hasHandoffLine(text)) edit.stripHandoff = true;
      const slice = textLines(text).map(l => SLICE_LINE.exec(l)).find(Boolean);
      if (slice && slice[1]) {
        if (okId(slice[1]) && (isOpen(proj, slice[1]) || done(slice[1]))) edit.sliceToParent = true;
        else edit.sliceKept = true;
      }
      if (edit.kind || edit.stripHandoff || edit.sliceToParent || edit.sliceKept || edit.notes.length) plan.itemEdits.push(edit);
    }
  }
  plan.itemEdits.sort((a, b) => byKey(`${a.proj}/${a.id}`, `${b.proj}/${b.id}`));
  plan.kindNeeded.sort((a, b) => byKey(`${a.proj}/${a.id}`, `${b.proj}/${b.id}`));
  plan.handoffUnmapped.sort((a, b) => byKey(a.key, b.key));
  plan.handoffActions.sort((a, b) => byKey(a.doc, b.doc));
  planLinks(plan, repos);
  planMaps(plan, wayfinder, mapProject);
  return plan;
}

const editLine = e => {
  const tokens = [e.kind && `kind ${e.kind} from prefix`, e.stripHandoff && 'strip Handoff', e.sliceToParent && 'Slice -> Parent', e.sliceKept && 'Slice: kept (value not an item id)', ...e.notes.map(d => `fold ${d}`)].filter(Boolean);
  return `- ${e.proj}/${e.id}: ${tokens.join('; ')}`;
};

const section = (name, lines) => [`## ${name} (${lines.length})`, ...(lines.length ? lines : ['none'])];

export function formatReport(plan, { apply = false } = {}) {
  const kindEdits = plan.itemEdits.filter(e => e.kind).length;
  const n = a => plan.handoffActions.filter(x => x.action === a).length;
  return [
    apply ? 'migrate-work-layer: apply' : 'migrate-work-layer: dry-run, nothing written',
    `plan: kind from prefix: ${kindEdits} items`,
    `plan: handoff docs: ${n('fold')} fold, ${n('drop')} drop, ${n('move')} move`,
    ...plan.handoffActions.filter(x => x.action === 'move').map(x => `plan: move ${x.doc} to ${x.dest}`),
    `plan: done items carrying Handoff: ${plan.doneWithHandoff || 0}, left untouched (user to confirm)`,
    ...section('kind-needed', plan.kindNeeded.map(k => `- ${k.proj}/${k.id}: kind needed, proposed none (pick one of ${KINDS.join('|')})`)),
    ...section('handoff-unmapped', plan.handoffUnmapped.map(h => `- ${h.key}: ${h.reason}`)),
    ...section('map-item-missing', plan.mapItemMissing.map(m => `- ${m.map}: ${m.reason} (item ${m.item})`)),
    ...section('ticket-resolution-added', plan.ticketNeeds.map(t => t.need === 'resolution' ? `- ${t.ticket}: needs Resolution (status ${t.status}, no ## Resolution)` : `- ${t.ticket}: needs user decision`)),
    ...section('link-backfill', [...plan.linkBackfill.map(l => `- ${l.proj}/${l.id}: ${l.branch} -> checkout ${l.checkout}, linked ${l.linked}`), ...plan.linkUnresolved.map(l => `- ${l.proj}/${l.id}: unresolved: ${l.reason}`)]),
    ...section('item-edits', plan.itemEdits.map(editLine)),
  ];
}

function parseFlags(args) {
  const o = { apply: false, repos: process.env.BANK_REPOS_DIR || join(homedir(), 'workspace'), wayfinder: join(ROOT, 'docs', 'wayfinder'), mapProject: '' };
  const val = { '--repos': 'repos', '--wayfinder': 'wayfinder', '--map-project': 'mapProject' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--apply') o.apply = true;
    else if (val[a]) { if (i + 1 >= args.length || !args[i + 1]) return null; o[val[a]] = args[++i]; }
    else return null;
  }
  o.mapProject ||= project(ROOT); // git runs in the framework checkout only when --map-project is absent
  return o;
}

export async function migrateMain(args) {
  const o = parseFlags(args);
  if (!o) { console.error(USAGE); return 2; }
  const plan = planMigration({ repos: o.repos, wayfinder: o.wayfinder, mapProject: o.mapProject });
  for (const l of formatReport(plan, { apply: o.apply })) console.log(l);
  return 0;
}
