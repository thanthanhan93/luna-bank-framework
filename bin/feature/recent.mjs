// `bank recent`: session timeline across projects; `--file <path>` lists sessions that touched a file (lines: bin/entity/log-list.mjs `recentLines()`). Used by: bin/bank.mjs `recent`.
import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { cap } from '../infra/fs.mjs';
import { project, repoRoot } from '../infra/git.mjs';
import { repoRelAny, fileLines } from '../entity/file-history.mjs';
import { recentLines } from '../entity/log-list.mjs';
export function recent(days) {
  const { lines } = recentLines(days);
  console.log(cap([`recent (${days}d; newest open time first; local times; "open" = no closed: and not curated, age since last edit):`, ...(lines.length ? lines : ['no sessions logged'])].join('\n')));
}

// `bank recent --file <path>`: sessions of the current project that modified or read the path (lines: bin/entity/file-history.mjs `fileLines()`).
// A relative path resolves against cwd (as git does); `$PWD` is the cwd spelling when it names the same directory (symlinked checkout).
const cwdSpelling = () => { const pwd = process.env.PWD; try { if (pwd && realpathSync(pwd) === realpathSync(process.cwd())) return pwd; } catch {} return process.cwd(); };
export function recentFile(path) {
  const root = repoRoot(process.cwd()), proj = project(process.cwd());
  const rel = repoRelAny(path.startsWith('/') || path.startsWith('~/') ? path : resolve(cwdSpelling(), path), root);
  const lines = fileLines(proj, rel, root);
  console.log(cap([`recent --file ${rel} (${proj}; best first: modified, narrow sessions; local times):`, ...(lines.length ? lines : ['no sessions touched this file'])].join('\n')));
}

// `bank recent [--days N | --file <path>]`: argument check, bank check and error mapping (moved from bin/cmd/recent.mjs). Returns the exit code.
export function recentMain(args) {
  const a = args.filter(Boolean), USAGE = 'usage: bank.mjs recent [--days N | --file <path>]';
  const fi = a.indexOf('--file'), i = a.indexOf('--days'), n = i >= 0 ? a[i + 1] : '2';
  const ok = fi >= 0 ? a.length === 2 && fi === 0 : a.length === (i >= 0 ? 2 : 0) && /^[1-9]\d*$/.test(n ?? '');
  if (!ok || (fi >= 0 && a[1].startsWith('--'))) { console.error(USAGE); return 2; }
  if (!existsSync(BANK)) { console.error(NO_BANK); return 2; }
  if (fi >= 0) {
    if (!project(process.cwd())) { console.error('bank: recent --file: not in a git repo'); return 1; }
    try { recentFile(a[1]); } catch (e) { console.error(`bank: recent: ${e.message}`); return 1; }
    return 0;
  }
  try { recent(Number(n)); } catch (e) { console.error(`bank: recent: ${e.message}`); return 1; }
  return 0;
}
