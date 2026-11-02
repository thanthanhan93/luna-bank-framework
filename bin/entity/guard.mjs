// Guard entity: the one owner of guards/<scope>/<id>/GUARD.md (declaration read, content-hash version) and of the event and effect names.
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { BANK } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';

export const GUARD_FILE = 'GUARD.md';
export const MOMENT_OF = { UserPromptSubmit: 'prompt-submit', PreToolUse: 'before-tool', PostToolUse: 'after-tool', Stop: 'turn-end', PreCompact: 'pre-compact' };
export const EVENTS = Object.values(MOMENT_OF);
export const CLIS = ['claude', 'opencode', 'pi'];
export const CHECK_FILE = 'check.mjs';
export const GUARD_ID_MAX = 60;
export const GUARD_ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const MATCH_KEYS = ['match-tool', 'match-path', 'match-command', 'match-content'];
export const EFFECTS = ['block', 'ask', 'inject', 'rewrite', 'snapshot', 'fix', 'continue', 'relay', 'replace'];
export const guardsDir = (bank = BANK) => join(bank, 'guards');
export const declVersion = raw => createHash('sha256').update(String(raw).replace(/\r\n/g, '\n')).digest('hex').slice(0, 8);

const visible = n => !n.startsWith('.');

export function readGuards(bank = BANK) {
  const root = guardsDir(bank);
  const out = [];
  for (const scope of dirs(root).filter(visible).sort()) {
    const sdir = join(root, scope);
    for (const id of dirs(sdir).filter(visible).sort()) {
      const dir = join(sdir, id), file = join(dir, GUARD_FILE);
      if (!existsSync(file)) continue;
      let raw;
      try { raw = readFileSync(file, 'utf8'); }
      catch { out.push({ id, scope, dir, fm: null, body: '', version: '', hasCheck: false, error: 'unreadable' }); continue; }
      const { fm, body } = parse(raw);
      out.push({ id, scope, dir, fm, body, version: declVersion(raw), hasCheck: existsSync(join(dir, CHECK_FILE)) });
    }
  }
  return out;
}
