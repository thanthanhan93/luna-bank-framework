// Guard entity: the one owner of guards/<scope>/<id>/GUARD.md (declaration read, content-hash version) and of the cell map (the routed moment and effect pairs) and the effect names.
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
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
function* guardFolders(bank) {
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
