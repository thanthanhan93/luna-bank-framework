// handoffCmd: atomic add|remove|list on work/<project>/CURRENT_HANDOFF.md. Used by: bin/cmd/handoff.mjs.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BANK, NO_BANK } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { withLock } from '../../infra/lock.mjs';
import { cacheRoot, initCacheDir } from '../../entity/cache.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { defaultProject } from '../../entity/session-projects.mjs';
import { appendAction } from '../../entity/action-ledger.mjs';

const REGISTRY_FILE = 'CURRENT_HANDOFF.md';
const VERBS = ['add', 'remove', 'list'];
const USAGE = 'usage: bank.mjs handoff add <log-path> [focus] | remove <log-path> | list [--project p]';
const HEADER = [
  '# Pending Handoffs',
  'Show this file only when the user asks for pending handoffs; never load it at session startup.',
  'Read a listed log and remove its line right after; keep the log file.',
];

/** @param {string} [s] */
// eslint-disable-next-line no-control-regex -- strips ASCII control chars from handoff entries
const oneLine = s => String(s || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim();
/** @param {string} proj */
const registryPath = proj => join(BANK, 'work', proj, REGISTRY_FILE);
/** @param {string} proj */
const lockOpts = proj => ({
  waitMs: cfg('timeouts.lock_wait_ms'),
  staleMs: cfg('timeouts.lock_stale_ms'),
  pollMs: cfg('timeouts.lock_poll_ms'),
  label: `work/${proj}/${REGISTRY_FILE}`,
});

/** @template T @param {string} proj @param {() => T} fn */
function withHandoffLock(proj, fn) {
  const dir = join(cacheRoot(BANK), 'handoff', proj);
  initCacheDir(BANK);
  mkdirSync(dir, { recursive: true });
  return withLock(dir, fn, lockOpts(proj));
}

/** @param {string} line */
function entryPath(line) {
  if (!line.startsWith('- ')) return null;
  const rest = line.slice(2);
  const sep = rest.indexOf(' - ');
  return (sep >= 0 ? rest.slice(0, sep) : rest).trim();
}

/** @param {string} file */
function readRegistryLines(file) {
  const trimmed = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  return trimmed ? trimmed.split('\n') : null;
}

/** @param {string} file @param {string[]} lines */
function writeAtomic(file, lines) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.tmp-${process.pid}-${randomUUID()}`);
  writeFileSync(tmp, lines.length ? `${lines.join('\n')}\n` : '');
  try { renameSync(tmp, file); }
  catch (e) { try { unlinkSync(tmp); } catch {} throw e; }
}

/** @param {string} file @param {string} proj @param {string[]} rest */
function addVerb(file, proj, rest) {
  const [rawPath, ...focusParts] = rest;
  const logPath = oneLine(rawPath);
  if (!logPath || rawPath.startsWith('--') || /\s/.test(rawPath.trim())) {
    console.error('usage: bank.mjs handoff add <log-path> [focus]');
    return 2;
  }
  const focus = oneLine(focusParts.join(' '));
  const entry = focus ? `- ${logPath} - ${focus}` : `- ${logPath}`;
  return withHandoffLock(proj, () => {
    const lines = (existsSync(file) ? readRegistryLines(file) : null) ?? [...HEADER];
    const idx = lines.findIndex(l => entryPath(l) === logPath);
    let next;
    if (idx >= 0) {
      next = lines.filter((l, i) => i === idx || entryPath(l) !== logPath);
      next[idx] = entry;
    } else {
      next = [...lines, entry];
    }
    writeAtomic(file, next);
    appendAction({ project: proj, action: 'handoff:add', detail: entry.slice(2) });
    console.log(entry);
    return 0;
  });
}

/** @param {string} file @param {string} proj @param {string[]} rest */
function removeVerb(file, proj, rest) {
  if (rest.length !== 1 || !rest[0] || rest[0].startsWith('--') || /\s/.test(rest[0].trim())) {
    console.error('usage: bank.mjs handoff remove <log-path>');
    return 2;
  }
  const logPath = rest[0].trim();
  return withHandoffLock(proj, () => {
    if (!existsSync(file)) {
      console.error(`bank: handoff: missing work/${proj}/${REGISTRY_FILE}`);
      return 2;
    }
    const lines = readRegistryLines(file);
    if (!lines) return 0;
    const next = lines.filter(l => entryPath(l) !== logPath);
    if (next.length !== lines.length) {
      writeAtomic(file, next);
      appendAction({ project: proj, action: 'handoff:remove', detail: logPath });
    }
    return 0;
  });
}

/** @param {string} file @param {string[]} rest */
function listVerb(file, rest) {
  if (rest.length) {
    console.error('usage: bank.mjs handoff list [--project p]');
    return 2;
  }
  if (!existsSync(file)) {
    console.log('no pending handoffs');
    return 0;
  }
  const entries = readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l.startsWith('- '));
  if (!entries.length) console.log('no pending handoffs');
  else for (const l of entries) console.log(l);
  return 0;
}

/** @param {string[]} [args] */
export async function handoffMain(args = []) {
  const allRest = args.filter(x => x !== undefined && x !== null);
  let proj;
  if (allRest.length >= 2 && allRest.at(-2) === '--project') {
    proj = allRest.splice(-2, 2)[1];
    if (!proj || proj.startsWith('--') || !isProjectName(proj)) {
      console.error('bank: handoff: --project needs a valid project name');
      return 2;
    }
  } else {
    proj = defaultProject();
  }
  if (!existsSync(BANK)) {
    console.error(NO_BANK);
    return 2;
  }
  const [verb, ...rest] = allRest;
  if (!verb || !VERBS.includes(verb)) {
    console.error(USAGE);
    return 2;
  }
  if (!proj || !isProjectName(proj)) {
    console.error('bank: handoff needs a project (git repo or --project <name>)');
    return 2;
  }
  const file = registryPath(proj);
  try {
    if (verb === 'add') return addVerb(file, proj, rest);
    if (verb === 'remove') return removeVerb(file, proj, rest);
    return listVerb(file, rest);
  } catch (e) {
    console.error(`bank: handoff: ${/** @type {Error} */ (e).message}`);
    return 2;
  }
}
