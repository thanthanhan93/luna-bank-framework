// Work-layer migration (slice 6): pure-read planMigration(), formatReport() dry-run text, migrateMain() flags; one-off, cold. Used by: bin/cmd/migrate-work-layer.mjs
import { join } from 'node:path';
import { homedir } from 'node:os';
import { BANK, ROOT } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { project } from '../infra/git.mjs';
import { isProjectName } from '../entity/project.mjs';

const USAGE = 'usage: bank migrate-work-layer [--apply] [--repos <dir>] [--wayfinder <dir>] [--map-project <p>]';
const SECTIONS = ['kind-needed', 'handoff-unmapped', 'map-item-missing', 'ticket-resolution-added', 'link-backfill'];

const emptyPlan = () => ({ kindNeeded: [], itemEdits: [], handoffActions: [], handoffUnmapped: [], linkBackfill: [], linkUnresolved: [], mapItemMissing: [], ticketNeeds: [] });

// Read-only. Fills nothing yet (Tasks 2-5 fill the arrays).
export function planMigration({ repos, wayfinder, mapProject } = {}) {
  const plan = emptyPlan();
  plan.projects = dirs(join(BANK, 'work')).filter(isProjectName);
  return plan;
}

const section = (name, lines) => [`## ${name} (${lines.length})`, ...(lines.length ? lines : ['none'])];

export function formatReport(plan, { apply = false } = {}) {
  return [
    apply ? 'migrate-work-layer: apply' : 'migrate-work-layer: dry-run, nothing written',
    ...section('kind-needed', []),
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
