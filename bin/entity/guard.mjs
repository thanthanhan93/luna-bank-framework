// Guard entity: the one owner of guards/<scope>/<id>/GUARD.md (declaration read, content-hash version), of the repo-to-bank folder mirror (`bank setup`) and of its match check (`bank check`) and of the cell map (the routed moment and effect pairs) and the effect names.
import { join, dirname } from 'node:path';
import { readFileSync, existsSync, readdirSync, cpSync, rmSync, mkdirSync, lstatSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { BANK } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';

export const GUARD_FILE = 'GUARD.md';
export const CELLS = { 'prompt-submit': ['block', 'inject'], 'before-tool': ['block'], 'after-tool': ['inject'], 'pre-compact': ['block'], 'subagent-start': ['inject'] };
// Blocks a CLI cannot enforce; agy has no PreCompact event (adapters/agy/README.md Gaps, which also lists its unrouted inject moments).
export const UNROUTED = [{ cli: 'opencode', moment: 'pre-compact', effect: 'block' }, { cli: 'agy', moment: 'pre-compact', effect: 'block' }];
export const MOMENT_OF = { UserPromptSubmit: 'prompt-submit', PreToolUse: 'before-tool', PostToolUse: 'after-tool', PreCompact: 'pre-compact', SubagentStart: 'subagent-start' };
export const EVENTS = Object.keys(CELLS);
export const CLIS = ['claude', 'opencode', 'agy'];
export const CHECK_FILE = 'check.mjs';
export const GUARD_ID_MAX = 60;
export const GUARD_ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const FIXTURE_NAME_RE = /^[a-z][a-z0-9-]*$/;
export const MATCH_KEYS = ['match-tool', 'match-path', 'match-command', 'match-content'];
export const EFFECTS = ['block', 'inject'];
export const GUARD_BODY_MAX = 2000;
export const guardsDir = (bank = BANK) => join(bank, 'guards');
/** @param {unknown} raw */
export const declVersion = raw => createHash('sha256').update(String(raw).replace(/\r\n/g, '\n')).digest('hex').slice(0, 8);

/** @param {string} n */
const visible = n => !n.startsWith('.');

/** @param {string} bank */
export function* guardFolders(bank) {
  const root = guardsDir(bank);
  for (const scope of dirs(root).filter(visible).sort()) {
    const sdir = join(root, scope);
    for (const id of dirs(sdir).filter(visible).sort()) yield { id, scope, dir: join(sdir, id) };
  }
}

export const guardFoldersWithoutDecl = (bank = BANK) => [...guardFolders(bank)].filter(f => !existsSync(join(f.dir, GUARD_FILE)));

export function readGuards(bank = BANK) {
  const out = [];
  for (const { id, scope, dir } of guardFolders(bank)) {
    const file = join(dir, GUARD_FILE);
    if (!existsSync(file)) continue;
    let raw;
    try { raw = readFileSync(file, 'utf8'); }
    catch { out.push({ id, scope, dir, fm: null, body: '', version: '', hasCheck: false, error: 'unreadable' }); continue; }
    const { fm, body } = parse(raw);
    out.push({ id, scope, dir, fm, body, version: declVersion(raw), hasCheck: existsSync(join(dir, CHECK_FILE)) });
  }
  return out;
}

/** @param {string} dir @param {string} [rel] @returns {string[]} every file under dir as a sorted relative path */
const filesUnder = (dir, rel = '') => readdirSync(join(dir, rel), { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? filesUnder(dir, join(rel, e.name)) : [join(rel, e.name)])).sort();

/** @param {string} src repo guard folder @param {string} dest bank guard folder @returns {'same' | 'missing' | 'differs'} */
export function guardCopyState(src, dest) {
  if (!existsSync(dest)) return 'missing';
  const a = filesUnder(src), b = filesUnder(dest);
  if (a.join('\n') !== b.join('\n')) return 'differs';
  return a.every(f => readFileSync(join(src, f)).equals(readFileSync(join(dest, f)))) ? 'same' : 'differs';
}

/** @param {string} root framework repo root @param {string} [bank] @returns {Array<{ scope: string, id: string, src: string, dest: string, state: 'same' | 'missing' | 'differs' }>} one row per repo guard folder */
export const guardDeployState = (root, bank = BANK) => [...guardFolders(root)].map(({ scope, id, dir }) => {
  const dest = join(guardsDir(bank), scope, id);
  return { scope, id, src: dir, dest, state: guardCopyState(dir, dest) };
});

/** Replaces dest with a file-for-file copy of src (extra files in dest are removed). When the bank guards root, the scope or dest is a symlink, copies over dest without deleting anything, so no deletion goes through the link. @param {string} src @param {string} dest */
export function deployGuardFolder(src, dest) {
  const scope = dirname(dest);
  /** @param {string} p @returns {boolean} */
  const isLink = p => lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
  if ([dirname(scope), scope, dest].some(isLink)) {
    cpSync(src, isLink(dest) ? realpathSync(dest) : dest, { recursive: true });
    return;
  }
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(scope, { recursive: true });
  cpSync(src, dest, { recursive: true });
}

/** Visible real (non-symlink) directories under d, name order; none when d is a symlink or not a directory. @param {string} d @returns {string[]} */
const visibleRealDirs = d => {
  const st = lstatSync(d, { throwIfNoEntry: false });
  if (!st?.isDirectory()) return [];
  return readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory() && visible(e.name)).map(e => e.name).sort();
};

/** Visible real bank guard folders no repo guard folder owns; a symlinked guards root, scope or guard folder is skipped. @param {string} root framework repo root @param {string} [bank] @returns {Array<{ scope: string, id: string, dir: string }>} */
export function staleGuardFolders(root, bank = BANK) {
  const owned = new Set([...guardFolders(root)].map(f => `${f.scope}/${f.id}`));
  return visibleRealDirs(guardsDir(bank))
    .flatMap(scope => visibleRealDirs(join(guardsDir(bank), scope)).map(id => ({ scope, id, dir: join(guardsDir(bank), scope, id) })))
    .filter(f => !owned.has(`${f.scope}/${f.id}`));
}
