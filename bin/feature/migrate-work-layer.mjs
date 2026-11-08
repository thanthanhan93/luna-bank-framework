// Work-layer migration (slice 6): pure-read planMigration(), formatReport() dry-run text, migrateMain() flags; one-off, cold. Used by: bin/cmd/migrate-work-layer.mjs
import { join } from 'node:path';
import { homedir } from 'node:os';
import { BANK, ROOT } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { project } from '../infra/git.mjs';
import { isProjectName } from '../entity/project.mjs';
import { KINDS, items } from '../entity/backlog.mjs';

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

// Read-only. Fills nothing yet (Tasks 2-5 fill the arrays).
export function planMigration({ repos, wayfinder, mapProject } = {}) {
  const plan = emptyPlan();
  plan.projects = dirs(join(BANK, 'work')).filter(isProjectName);
  for (const proj of plan.projects) {
    for (const it of items(proj, { states: false }).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      if (it.kind) continue;
      const kind = kindFromPrefix(it.id);
      if (kind) plan.itemEdits.push({ proj, id: it.id, kind, stripHandoff: false, sliceToParent: false, notes: [] });
      else plan.kindNeeded.push({ proj, id: it.id, proposed: null });
    }
  }
  return plan;
}

const section = (name, lines) => [`## ${name} (${lines.length})`, ...(lines.length ? lines : ['none'])];

export function formatReport(plan, { apply = false } = {}) {
  const kindEdits = plan.itemEdits.filter(e => e.kind).length;
  return [
    apply ? 'migrate-work-layer: apply' : 'migrate-work-layer: dry-run, nothing written',
    `plan: kind from prefix: ${kindEdits} items`,
    ...section('kind-needed', plan.kindNeeded.map(k => `- ${k.proj}/${k.id}: kind needed, proposed none (pick one of ${KINDS.join('|')})`)),
    ...section('handoff-unmapped', []),
    ...section('map-item-missing', []),
    ...section('ticket-resolution-added', []),
    ...section('link-backfill', []),
    ...section('item-edits', []),
  ];
}

function parseFlags(args) {
  const o = { apply: false, repos: process.env.BANK_REPOS_DIR || join(homedir(), 'workspace'), wayfinder: join(ROOT, 'docs', 'wayfinder'), mapProject: project(ROOT) };
  const val = { '--repos': 'repos', '--wayfinder': 'wayfinder', '--map-project': 'mapProject' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--apply') o.apply = true;
    else if (val[a]) { if (i + 1 >= args.length || !args[i + 1]) return null; o[val[a]] = args[++i]; }
    else return null;
  }
  return o;
}

export async function migrateMain(args) {
  const o = parseFlags(args);
  if (!o) { console.error(USAGE); return 2; }
  const plan = planMigration({ repos: o.repos, wayfinder: o.wayfinder, mapProject: o.mapProject });
  for (const l of formatReport(plan, { apply: o.apply })) console.log(l);
  return 0;
}
