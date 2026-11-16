// Forever sources for measures that read durable trees and history.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ROOT } from '../../infra/roots.mjs';
import { git } from '../../infra/git.mjs';
import { mergedPrs } from '../../infra/gh.mjs';
import { dirs, load, mds } from '../../infra/fs.mjs';
import { knowledgeFiles, notesRoot } from '../../entity/note.mjs';
import { WORK_DIR } from '../../entity/layers.mjs';
import { logDate, logPlatform } from '../../entity/log.mjs';
import { isStub, stubLogWrites } from '../../entity/stub.mjs';
import { readGuards } from '../../entity/guard.mjs';
import { CURATE_COMMIT_PREFIX } from '../curate/commit.mjs';

const PR_FIELDS = ['number', 'title', 'createdAt', 'mergedAt', 'files'];

function bankTree({ bank }) {
  const notes = knowledgeFiles(bank).map(f => ({ rel: `knowledge/${f}`, scope: f.includes('/') ? f.split('/')[0] : 'root', fm: load(join(notesRoot(bank), f))?.fm ?? {} }));
  const logs = [], stubs = [];
  for (const p of dirs(join(bank, WORK_DIR))) for (const d of [join(bank, WORK_DIR, p, 'log'), join(bank, WORK_DIR, p, 'log', 'archive')]) for (const f of mds(d)) {
    let text;
    try { text = readFileSync(join(d, f), 'utf8'); } catch { continue; }
    if (isStub(f)) stubs.push({ text, platform: logPlatform(text), writes: stubLogWrites(text) });
    else if (logDate(f) !== '?') logs.push({ file: join(d, f), name: basename(f), date: logDate(f), text, platform: logPlatform(text) });
  }
  const curateHistory = git('log', `--grep=^${CURATE_COMMIT_PREFIX}`, '--name-status', '--format=@%cI', { cwd: bank, long: true });
  const writes = new Map();
  let at = null;
  for (const line of curateHistory.split('\n')) {
    if (line.startsWith('@')) { at = line.slice(1); continue; }
    const match = /^[AM]\t((?:knowledge|rules|skills)\/\S+)$/.exec(line);
    if (match && at) writes.set(match[1], at);
  }
  const items = [...writes].map(([path, date]) => { const exists = existsSync(join(bank, path)); return { path, date, exists, fm: exists ? load(join(bank, path))?.fm ?? {} : {} }; });
  return { notes, logs, stubs, guards: readGuards(bank), curateHistory, items };
}

function repo({ repo = ROOT } = {}) {
  return { root: repo, orchestrateTree: git('ls-tree', '-r', '-l', 'HEAD', 'agent-skills/orchestration/orchestrate/', { cwd: repo }), history: git('log', '--format=%cI%x09%s', { cwd: repo, long: true }) };
}

function prs({ repo = ROOT } = {}) {
  const rows = mergedPrs(repo, PR_FIELDS);
  if (!rows) throw new Error('merged PRs unavailable');
  return rows;
}

export const FOREVER = { prs, 'bank-tree': bankTree, repo };
