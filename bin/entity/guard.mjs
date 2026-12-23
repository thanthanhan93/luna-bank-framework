// Guard entity: the one owner of guards/<scope>/<id>/GUARD.md (declaration read, content-hash version), of the repo-to-bank folder deploy (`bank setup`), its deploy record and its match check (`bank check`) and of the cell map (the routed moment and effect pairs) and the effect names.
import { join, dirname } from 'node:path';
import { readFileSync, existsSync, readdirSync, cpSync, rmSync, mkdirSync, lstatSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { BANK } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { readJson, writeJson } from '../infra/util.mjs';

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

/** @param {string} p @returns {boolean} true for a symlink, dangling included */
const isLink = p => lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/** @param {string} src repo guard folder @param {string} dest bank guard folder @returns {'same' | 'missing' | 'differs'} an unreadable dest differs */
export function guardCopyState(src, dest) {
  if (!existsSync(dest)) return 'missing';
  const files = filesUnder(src), contents = files.map(f => readFileSync(join(src, f)));
  let same = false;
  try { same = files.join('\n') === filesUnder(dest).join('\n') && files.every((f, i) => contents[i].equals(readFileSync(join(dest, f)))); } catch {}
  return same ? 'same' : 'differs';
}

/** @param {string} root framework repo root @param {string} [bank] @returns {Array<{ scope: string, id: string, src: string, dest: string, state: 'same' | 'missing' | 'differs' }>} one row per repo guard folder; a dest behind a symlink differs, whatever it holds */
export const guardDeployState = (root, bank = BANK) => [...guardFolders(root)].map(({ scope, id, dir }) => {
  const dest = join(guardsDir(bank), scope, id);
  return { scope, id, src: dir, dest, state: guardDestLinked(scope, id, bank) ? 'differs' : guardCopyState(dir, dest) };
});

/** True when the bank guards root, the scope or the guard folder itself is a symlink, so a deploy would write outside the bank or replace the link. @param {string} scope @param {string} id @param {string} [bank] @returns {boolean} */
export const guardDestLinked = (scope, id, bank = BANK) => [guardsDir(bank), join(guardsDir(bank), scope), join(guardsDir(bank), scope, id)].some(isLink);

/** Replaces dest with a file-for-file copy of src (extra files in dest are removed). @param {string} src @param {string} dest */
export function deployGuardFolder(src, dest) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
}

/** Visible real (non-symlink) directories under d, name order; none when d itself is a symlink. @param {string} d @returns {string[]} */
const visibleRealDirs = d => (existsSync(d) && !isLink(d) ? readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory() && visible(e.name)).map(e => e.name).sort() : []);

/** @param {string} [bank] @returns {string} the file listing each `<scope>/<id>` setup deployed; hidden, so no guard reader sees it */
export const deployRecordFile = (bank = BANK) => join(guardsDir(bank), '.deployed.json');

/** @param {string} file @returns {string[] | null} null when the file is absent; throws when it is not a JSON list */
function readGuardList(file) {
  if (!existsSync(file)) return null;
  const list = readJson(file);
  if (!Array.isArray(list)) throw new Error('not a JSON list');
  return list;
}

/** Real bank guard folders setup deployed that no repo guard folder owns any more. A bank with no deploy record yet is matched against the repo's `guards/.retired.json`, the guards deployed and dropped before the record existed. Any other bank guard is the user's; symlinked roots, scopes and guard folders are skipped. Throws when the deploy record is unreadable. @param {string} root framework repo root @param {string} [bank] @returns {Array<{ scope: string, id: string, dir: string }>} */
export function staleGuardFolders(root, bank = BANK) {
  const deployed = new Set(readGuardList(deployRecordFile(bank)) ?? readGuardList(join(guardsDir(root), '.retired.json')));
  const owned = new Set([...guardFolders(root)].map(f => `${f.scope}/${f.id}`));
  return visibleRealDirs(guardsDir(bank))
    .flatMap(scope => visibleRealDirs(join(guardsDir(bank), scope)).map(id => ({ scope, id, dir: join(guardsDir(bank), scope, id) })))
    .filter(f => deployed.has(`${f.scope}/${f.id}`) && !owned.has(`${f.scope}/${f.id}`));
}

/** Rewrites the deploy record to the repo guards whose bank copy matches; an unchanged record, or a symlinked guards root, is not written. @param {string} root framework repo root @param {string} [bank] */
export function recordDeployedGuards(root, bank = BANK) {
  if (isLink(guardsDir(bank))) return;
  const now = guardDeployState(root, bank).filter(r => r.state === 'same').map(r => `${r.scope}/${r.id}`);
  if (JSON.stringify(readGuardList(deployRecordFile(bank))) !== JSON.stringify(now)) writeJson(deployRecordFile(bank), now);
}
