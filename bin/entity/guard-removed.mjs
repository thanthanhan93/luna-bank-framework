// Guard removal-record entity: the one owner of guards/<scope>/.removed/<id>/<hash>/ and its removed.jsonl; used by guard remove, add (restore) and curate.
import { mkdirSync, renameSync, rmSync, readdirSync, appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GUARD_FILE, readGuards, guardsDir, declVersion } from './guard.mjs';
import { findGuard } from './guard-view.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { today } from '../infra/time.mjs';
import { one } from '../infra/util.mjs';
import { dirs } from '../infra/fs.mjs';
import { BANK } from '../infra/roots.mjs';

export const REMOVED_DIR = '.removed';
export const REMOVED_LOG = 'removed.jsonl';
export const REASON_CLASSES = ['not-expected', 'check-wrong', 'noisy'];
export const removedDir = (bank, scope, id) => join(guardsDir(bank), scope, REMOVED_DIR, id);

const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);

function reserve(parent, base) {
  mkdirSync(parent, { recursive: true });
  for (let i = 1; ; i++) {
    const hash = i === 1 ? base : `${base}-${i}`;
    try { mkdirSync(join(parent, hash)); return hash; }
    catch (e) { if (e?.code !== 'EEXIST') throw e; }
  }
}

export function removeGuard(id, { reasonClass, reason, who, bank = BANK, scope = '', now = new Date(), snapshots = '' } = {}) {
  if (!REASON_CLASSES.includes(reasonClass)) throw fail('bad-class', `class must be one of ${REASON_CLASSES.join(', ')}`);
  const why = reason == null ? '' : one(reason);
  if (!why) throw fail('bad-reason', 'reason must not be empty');
  const found = findGuard(readGuards(bank), id, scope);
  if (found.error === 'unknown') throw fail('unknown', `no guard ${id}`);
  if (found.error === 'ambiguous') throw fail('ambiguous', `${id} exists in scopes: ${found.scopes.join(', ')}`, { scopes: found.scopes });
  const g = found.guard;
  const parent = removedDir(bank, g.scope, g.id);
  const hash = reserve(parent, g.version), dir = join(parent, hash);
  try { renameSync(g.dir, dir); }
  catch (e) {
    try { if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true }); } catch {}
    if (e?.code === 'ENOENT') throw fail('unknown', `no guard ${id}`);
    throw e;
  }
  const src = g.fm?.source;
  const entry = { date: today(now), who, class: reasonClass, reason: why, lessons: src == null || src === '' ? [] : [].concat(src).map(String), hash };
  if (snapshots) entry.snapshots = snapshots;
  try { appendFileSync(join(parent, REMOVED_LOG), JSON.stringify(entry) + '\n'); }
  catch (e) { throw fail('record', `moved to ${dir} but the removal record failed: ${e.code || e.message}`, { dir, hash }); }
  return { dir, hash, entry };
}

function readLog(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const o = JSON.parse(line); if (o && typeof o === 'object' && !Array.isArray(o)) out.push(o); } catch {}
  }
  return out;
}

function readDecl(id, scope, dir) {
  try {
    const raw = readFileSync(join(dir, GUARD_FILE), 'utf8');
    const { fm, body } = parse(raw);
    return { id, scope, dir, fm, body, version: declVersion(raw) };
  } catch { return null; }
}

export function readRemoved(bank = BANK) {
  const out = [];
  const root = guardsDir(bank);
  for (const scope of dirs(root).filter(n => !n.startsWith('.')).sort()) {
    const base = join(root, scope, REMOVED_DIR);
    for (const id of dirs(base).sort()) {
      const idDir = join(base, id);
      const removed = readLog(join(idDir, REMOVED_LOG));
      const hash = removed.length ? removed.at(-1).hash : dirs(idDir).sort().at(-1);
      out.push({ id, scope, decl: typeof hash === 'string' && hash ? readDecl(id, scope, join(idDir, hash)) : null, removed });
    }
  }
  return out;
}
