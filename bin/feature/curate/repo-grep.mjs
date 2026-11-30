// Pre-step for curate funnel: grep claims against repository code.
import { runFiles } from '../../entity/run.mjs';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cfg } from '../../infra/config.mjs';
import { gitMs } from '../../infra/git.mjs';
import { overviewPath } from '../../entity/note.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';

export const NO_REPO_PATH = 'no-repo-path';
const grepMs = () => cfg('timeouts.grep_ms');

/** @param {string} p */
function expandHome(p) {
  if (p === '~') return homedir();
  if (p.startsWith('~/')) return join(homedir(), p.slice(2));
  return p;
}

/** @param {string} d */
function gitRoot(d) {
  try {
    return execFileSync('git', ['-C', d, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: gitMs(),
    }).trim();
  } catch {
    return '';
  }
}

/** @param {string} project */
export function resolveRepoPath(project) {
  if (project === 'global') return '';
  const overviewFile = overviewPath(project);
  if (existsSync(overviewFile)) {
    try {
      const text = readFileSync(overviewFile, 'utf8');
      const lines = text.split('\n');
      let inRepoSection = false;
      for (const line of lines) {
        if (/^##\s+Repo\s+path/i.test(line)) {
          inRepoSection = true;
          continue;
        }
        if (inRepoSection && /^##\s+/.test(line)) {
          inRepoSection = false;
        }
        const isLegacyRepo = /^Repo:\s*/i.test(line);
        if (inRepoSection || isLegacyRepo) {
          const content = isLegacyRepo ? line.replace(/^Repo:\s*/i, '') : line;
          for (const m of content.matchAll(/(?:^|[\s`])(~?\/[^\s`]+)/g)) {
            let p = expandHome(m[1].replace(/[.,;:)\]>'"`]+$/, ''));
            try {
              if (existsSync(p) && statSync(p).isDirectory()) {
                const root = gitRoot(p);
                if (root) return root;
              }
            } catch {}
          }
        }
      }
    } catch {}
  }

  return '';
}

const STOPWORDS = new Set([
  'this', 'that', 'with', 'note', 'claim', 'claims', 'file', 'check', 'the', 'and', 'for', 'from', 'into',
  'when', 'then', 'than', 'also', 'only', 'some', 'such', 'each', 'which', 'been', 'were', 'will', 'would',
  'could', 'should', 'does', 'have', 'has', 'had', 'was', 'are', 'but', 'not', 'you', 'your', 'its', 'their',
  'they', 'them', 'what', 'where', 'about', 'after', 'before', 'between', 'while', 'because', 'other',
  'more', 'most', 'same', 'every', 'uses', 'used', 'using', 'make', 'made', 'need', 'needs', 'work', 'works',
  'like', 'just', 'want', 'wants', 'here', 'there', 'these', 'those',
]);

/** @param {string} text */
export function extractKeywords(text) {
  /** @type {Set<string>} */
  const set = new Set();
  /** @param {string} t */
  const keep = t => !STOPWORDS.has(t.toLowerCase());

  const backticked = text.match(/`([^`]+)`/g);
  if (backticked) {
    for (const b of backticked) {
      const val = b.slice(1, -1).trim();
      if (val.length >= 3 && keep(val)) set.add(val);
    }
  }

  const files = text.match(/[\w.-]+\/[^\s,;`()]+|[\w-]+\.[a-zA-Z0-9]{1,6}/g);
  if (files) {
    for (const f of files) {
      if (f.length >= 4 && keep(f)) set.add(f);
    }
  }

  const tokens = text.match(/\b[A-Za-z_][A-Za-z0-9_]{3,}\b/g);
  if (tokens) {
    for (const t of tokens) {
      if (keep(t)) set.add(t);
    }
  }

  return [...set];
}

/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {(line: string) => void} onLine
 * @returns {Promise<{ status: number | null, failed: boolean }>}
 */
function streamLines(cmd, args, onLine) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: grepMs() });
    let spawnError = false;
    child.on('error', () => { spawnError = true; });
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', onLine);
    child.on('close', status => resolve({ status, failed: spawnError || status === null }));
  });
}

/** @param {{ status: number | null, failed: boolean }} r */
const rgFailed = r => r.failed || /** @type {number} */ (r.status) > 1;

/** @param {string[]} keywords */
function makeTop(keywords) {
  const hitsLimit = cfg('curate.grep_hits_count');
  /** @type {{ key: string, file: string, line: number, text: string, score: number }[]} */
  const top = [];
  /**
   * @param {string} file
   * @param {number} line
   * @param {string} text
   */
  const add = (file, line, text) => {
    const key = `${file}:${line}`;
    if (top.some(c => c.key === key)) return;
    const score = keywords.filter(k => text.includes(k)).length;
    if (top.length === hitsLimit) {
      let weakest = 0;
      for (let i = 1; i < hitsLimit; i++) if (top[i].score <= top[weakest].score) weakest = i;
      if (score <= top[weakest].score) return;
      top.splice(weakest, 1);
    }
    top.push({ key, file, line, text, score });
  };
  const hits = () => top.sort((a, b) => b.score - a.score).map(({ file, line, text }) => ({ file, line, text }));
  return { add, hits };
}

// rg exits 0 on a match, 1 on none; a spawn error, timeout or exit 2 is a failed call.
/**
 * @param {string} repoPath
 * @param {string[]} extra
 * @param {string[]} kws
 * @param {ReturnType<typeof makeTop>} top
 */
function rgSearch(repoPath, extra, kws, top) {
  /** @param {string} line */
  const onLine = line => {
    const match = line.match(/^([^:]+):(\d+):(.*)$/);
    if (!match) return;
    let f = match[1];
    if (f.startsWith(repoPath)) {
      f = f.slice(repoPath.length).replace(/^[/\\]+/, '');
    }
    top.add(f, Number(match[2]), match[3].trim());
  };
  return streamLines('rg', ['--fixed-strings', '--line-number', ...extra, '--max-columns', '300', '--max-columns-preview', ...kws.flatMap(k => ['-e', k]), '--', repoPath], onLine);
}

/**
 * @param {string} repoPath
 * @param {string[]} keywords
 */
async function countKeywords(repoPath, keywords) {
  const counts = new Map();
  let minCount = Infinity;
  let failed = false;
  for (const kw of keywords) {
    let kwCount = 0;
    const countRes = await streamLines('rg', ['--fixed-strings', '--count-matches', '--', kw, repoPath], cl => {
      const num = Number(cl.split(':').pop());
      if (!isNaN(num)) kwCount += num;
    });
    if (rgFailed(countRes)) failed = true;
    if (kwCount > 0 && kwCount < minCount) minCount = kwCount;
    counts.set(kw, kwCount);
  }
  return { counts, minCount, failed };
}

/**
 * @param {string} repoPath
 * @param {string[]} keywords
 * @param {ReturnType<typeof makeTop>} top
 */
async function gitLogHits(repoPath, keywords, top) {
  const inGit = !!gitRoot(repoPath);
  let failed = false;
  for (const kw of keywords) {
    const res = await streamLines('git', ['-C', repoPath, 'log', '--fixed-strings', `--grep=${kw}`, '--format=%H%x1f%s'], line => {
      const sep = line.indexOf('\x1f');
      if (sep >= 0) top.add(line.slice(0, sep), 0, line.slice(sep + 1).trim());
    });
    // a non-git repo path makes git log exit 128 every time: only a timeout or a failure inside a git repo counts
    if (res.failed || (res.status !== 0 && inGit)) failed = true;
  }
  return failed;
}

/**
 * @param {string} repoPath
 * @param {string[]} keywords
 */
async function runRipgrep(repoPath, keywords) {
  const check = spawnSync('rg', ['--version'], { encoding: 'utf8' });
  if (check.error || check.status !== 0) {
    return { ok: false, hits: [], count: 0 };
  }

  const top = makeTop(keywords);
  let failed = rgFailed(await rgSearch(repoPath, ['--max-count', '50'], keywords, top));

  const { counts, minCount, failed: countFailed } = await countKeywords(repoPath, keywords);
  if (countFailed) failed = true;

  const genericCount = cfg('curate.grep_generic_count');
  if (minCount < genericCount) {
    if (rgFailed(await rgSearch(repoPath, [], keywords.filter(k => counts.get(k) === minCount), top))) failed = true;
  }

  if (await gitLogHits(repoPath, keywords, top)) failed = true;

  if (failed) return { ok: false, hits: [], count: 0 };
  return { ok: true, hits: top.hits(), count: Number.isFinite(minCount) ? minCount : 0 };
}

/** @param {{ dir: string }} R */
export async function repoGrep(R) {
  const claimsPath = runFiles(R.dir).claimsFact;
  if (!existsSync(claimsPath)) {
    throw new Error(`claims-fact.json missing in ${R.dir}`);
  }

  const claims = readJson(claimsPath);
  const out = [];

  for (const claim of claims) {
    const repoPath = resolveRepoPath(claim.scope);
    if (!repoPath) {
      out.push({
        ...claim,
        ungrepped: true,
        ...(claim.scope === 'global' ? {} : { gap: NO_REPO_PATH }),
      });
      continue;
    }

    const keywords = extractKeywords(claim.claim);
    if (keywords.length === 0) {
      out.push({
        ...claim,
        grep: { hits: [], count: 0, generic: false },
      });
      continue;
    }

    let rgRes;
    try {
      rgRes = await runRipgrep(repoPath, keywords);
    } catch {
      rgRes = { ok: false, hits: [], count: 0 };
    }

    if (!rgRes.ok) {
      out.push({
        ...claim,
        ungrepped: true,
      });
      continue;
    }

    const generic = rgRes.count >= cfg('curate.grep_generic_count');
    out.push({
      ...claim,
      grep: {
        hits: rgRes.hits,
        count: rgRes.count,
        generic,
      },
    });
  }

  writeJson(runFiles(R.dir).claimsGrepped, out);
  return 0;
}
