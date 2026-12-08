// Server-side reader for Live Bank dashboard data: bank git sync, backlog cleanup leftovers, and log stubs by CLI. Used by: bin/feature/live/serve.mjs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WORK_DIR } from '../../entity/layers.mjs';
import { items, doneItems, doneParents } from '../../entity/backlog.mjs';
import { closedMs, logDate, logPlatform } from '../../entity/log.mjs';
import { projectList } from '../../entity/project.mjs';
import { isStub, stubCovered } from '../../entity/stub.mjs';
import { cfg, DAY_MS } from '../../infra/config.mjs';
import { mds } from '../../infra/fs.mjs';
import { git } from '../../infra/git.mjs';
import { BANK } from '../../infra/roots.mjs';
import { today } from '../../infra/time.mjs';
import { secretOf } from '../bank/sync.mjs';

const WIN_DAYS = /** @type {Record<string, number>} */ ({ today: 1, '7d': 7, '2w': 14, '1m': 30 });

/**
 * @param {string} bank
 * @returns {{ ahead: number | null, hasUpstream: boolean, dirty: number, commits: Array<{ sha: string, at: string, msg: string }>, pushed: Array<{ sha: string, at: string, msg: string }>, dirtyFiles: Array<{ path: string, status: string }> }}
 */
function readBankSync(bank) {
  const aheadRaw = git('rev-list', '--count', '@{u}..HEAD', { cwd: bank });
  const hasUpstream = aheadRaw !== '';
  const ahead = hasUpstream ? Number(aheadRaw) : null;

  /** @param {string} line */
  const parseCommit = (line) => {
    const [sha = '', at = '', ...rest] = line.split('\t');
    return { sha, at, msg: rest.join('\t') };
  };

  const commits = hasUpstream && ahead && ahead > 0
    ? git('log', '@{u}..HEAD', '--format=%h\t%cI\t%s', '-n', '20', { cwd: bank }).split('\n').filter(Boolean).map(parseCommit)
    : [];
  const pushed = hasUpstream
    ? git('log', '@{u}', '--format=%h\t%cI\t%s', '-n', '3', { cwd: bank }).split('\n').filter(Boolean).map(parseCommit)
    : git('log', 'HEAD', '--format=%h\t%cI\t%s', '-n', '3', { cwd: bank }).split('\n').filter(Boolean).map(parseCommit);

  const ents = git('status', '--porcelain', '-z', '-uall', { cwd: bank }).split('\0').filter(Boolean);
  /** @type {Array<{ path: string, status: string }>} */
  const dirtyFiles = [];
  for (let i = 0; i < ents.length; i++) {
    const code = ents[i].slice(0, 2).trim() || '?';
    const path = ents[i].slice(3);
    if (/[RC]/.test(ents[i].slice(0, 2)) && i + 1 < ents.length) i++;
    if (secretOf(path)) continue;
    dirtyFiles.push({ path, status: code });
  }

  return { ahead, hasUpstream, dirty: dirtyFiles.length, commits, pushed, dirtyFiles };
}

/**
 * @param {string} reason
 * @returns {'worktree' | 'branch' | 'claim'}
 */
function leftoverKind(reason) {
  if (/worktree/i.test(reason)) return 'worktree';
  if (/branch/i.test(reason)) return 'branch';
  return 'claim';
}

/**
 * @param {string} bank
 * @param {string[]} projs
 * @returns {Array<{ project: string, kind: string, name: string, detail: string, tone: 'act' | 'watch' }>}
 */
function readLeftovers(bank, projs) {
  if (bank !== BANK) return [];
  /** @type {Array<{ project: string, kind: string, name: string, detail: string, tone: 'act' | 'watch' }>} */
  const out = [];
  const todoMax = cfg('backlog.done_todo_max_count');
  const doneDays = cfg('windows.backlog_done_days');

  for (const p of projs) {
    /** @type {ReturnType<typeof items>} */
    let all = [];
    try { all = items(p); } catch { all = []; }
    for (const x of all) {
      if (x.state !== 'idle') continue;
      const reason = x.reason || 'idle claim';
      const tone = /dead|missing|merged|orphan/i.test(reason) ? 'act' : 'watch';
      out.push({
        project: p,
        kind: leftoverKind(reason),
        name: x.key || x.id,
        detail: `${reason}${x.owner ? ` (${x.owner})` : ''}`,
        tone,
      });
    }
    try {
      for (const id of doneParents(p)) {
        out.push({ project: p, kind: 'parent', name: id, detail: 'all children done', tone: 'watch' });
      }
    } catch {}
    try {
      for (const d of doneItems(p, doneDays)) {
        for (const t of d.openTodos.slice(0, todoMax)) {
          out.push({ project: p, kind: 'done-todo', name: `${d.id} (${d.date})`, detail: t.slice(0, 100), tone: 'watch' });
        }
      }
    } catch {}
  }
  return out;
}

/**
 * @param {string} platform
 * @returns {'claude' | 'opencode' | 'agy' | 'unknown'}
 */
function normalizeCli(platform) {
  if (platform === 'claude-code' || platform === 'claude') return 'claude';
  if (platform === 'opencode') return 'opencode';
  if (platform === 'agy') return 'agy';
  return 'unknown';
}

/**
 * @param {string} bank
 * @param {string[]} projs
 * @param {string} cutoffDate
 */
function readLogStubs(bank, projs, cutoffDate) {
  const byCli = { claude: 0, opencode: 0, agy: 0 };
  const endedByCli = { claude: 0, opencode: 0, agy: 0 };
  const coveredByCli = { claude: 0, opencode: 0, agy: 0 };
  let unknown = 0;
  let unknownEnded = 0;
  let unknownCovered = 0;
  let logsTotal = 0;
  let stubsTotal = 0;
  let endedTotal = 0;
  let coveredTotal = 0;

  for (const p of projs) {
    for (const dir of [join(bank, WORK_DIR, p, 'log'), join(bank, WORK_DIR, p, 'log', 'archive')]) {
      for (const f of mds(dir)) {
        const d = logDate(f);
        if (d === '?' || d < cutoffDate) continue;
        let text = '';
        try { text = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
        if (isStub(f)) {
          stubsTotal++;
          const cli = normalizeCli(logPlatform(text));
          const ended = closedMs(text) > 0;
          const covered = ended && stubCovered(text);
          if (ended) endedTotal++;
          if (covered) coveredTotal++;
          if (cli === 'unknown') {
            unknown++;
            if (ended) unknownEnded++;
            if (covered) unknownCovered++;
          } else {
            byCli[cli]++;
            if (ended) endedByCli[cli]++;
            if (covered) coveredByCli[cli]++;
          }
        } else {
          logsTotal++;
        }
      }
    }
  }
  return { byCli, endedByCli, coveredByCli, unknown, unknownEnded, unknownCovered, logsTotal, stubsTotal, endedTotal, coveredTotal };
}

/**
 * Read live bank sync, backlog cleanup leftovers, and log stub counts for the selected window.
 *
 * @param {{ bank?: string, win?: string, now?: number }} [opts]
 */
export function readLiveBank({ bank = BANK, win = 'today', now = Date.now() } = {}) {
  const days = WIN_DAYS[win] ?? 1;
  const cutoffDate = today(new Date(now - (days - 1) * DAY_MS));
  const projs = projectList(bank);
  return {
    win,
    now,
    sync: readBankSync(bank),
    leftovers: readLeftovers(bank, projs),
    stubs: readLogStubs(bank, projs, cutoffDate),
  };
}
