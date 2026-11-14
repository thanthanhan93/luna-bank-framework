// Pre-step for curate funnel: grep claims against repository code.
// Spec: docs/proposals/2026-10-24-curate-role-split.md / Task 14.
import { existsSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { BANK } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { gitMs } from '../../infra/git.mjs';
import { cwdOf } from '../../entity/log.mjs';
import { STUB_MARK } from '../../entity/stub.mjs';
import { overviewPath } from '../../entity/note.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';

const FILE_LINE_RE = /[\w./-]+\.\w+:\d+/;
const grepMs = () => cfg('timeouts.grep_ms');

// Expand ~ in path
function expandHome(p) {
  if (p === '~') return homedir();
  if (p.startsWith('~/')) return join(homedir(), p.slice(2));
  return p;
}

// Git root of directory or empty string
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

// Resolve repo path from knowledge/<p>/overview.md or stub's cwd: line
export function resolveRepoPath(project, claimLog) {
  // 1. Try overview.md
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
        // Legacy "Repo:" line
        const isLegacyRepo = /^Repo:\s*/i.test(line);
        if (inRepoSection || isLegacyRepo) {
          const content = isLegacyRepo ? line.replace(/^Repo:\s*/i, '') : line;
          // Match paths starting with / or ~/ ; prefix may be a backtick, so backtick-wrapped paths match too
          for (const m of content.matchAll(/(?:^|[\s`])(~?\/[^\s`]+)/g)) {
            // Strip trailing punctuation left by prose around the path, including
            // the closing paren of "(default ~/path)" and closing quotes/brackets
            let p = expandHome(m[1].replace(/[.,;:)\]>'"`]+$/, ''));
            try {
              if (existsSync(p) && statSync(p).isDirectory()) {
                const root = gitRoot(p);
                if (root) return root;
                return p;
              }
            } catch {}
          }
        }
      }
    } catch {}
  }

  // 2. If claim's log is a stub (contains -stub-), check cwd: line under work/<project>/log/<stub>
  if (claimLog && claimLog.includes(STUB_MARK)) {
    const stubFile = join(BANK, 'work', project, 'log', claimLog);
    if (existsSync(stubFile)) {
      try {
        const text = readFileSync(stubFile, 'utf8');
        const stubCwd = cwdOf(text);
        if (stubCwd) {
          // Strip a .worktrees/<branch> component so the path points at the main checkout root
          const cwd = expandHome(stubCwd).replace(/\/\.worktrees\/[^/]+/, '');
          try {
            if (existsSync(cwd)) {
              const root = gitRoot(cwd);
              if (root) return root;
              return cwd;
            }
          } catch {}
        }
      } catch {}
    }
  }

  return '';
}

// Common English stopwords dropped from keyword extraction
const STOPWORDS = new Set([
  'this', 'that', 'with', 'note', 'claim', 'claims', 'file', 'check', 'the', 'and', 'for', 'from', 'into',
  'when', 'then', 'than', 'also', 'only', 'some', 'such', 'each', 'which', 'been', 'were', 'will', 'would',
  'could', 'should', 'does', 'have', 'has', 'had', 'was', 'are', 'but', 'not', 'you', 'your', 'its', 'their',
  'they', 'them', 'what', 'where', 'about', 'after', 'before', 'between', 'while', 'because', 'other',
  'more', 'most', 'same', 'every', 'uses', 'used', 'using', 'make', 'made', 'need', 'needs', 'work', 'works',
  'like', 'just', 'want', 'wants', 'here', 'there', 'these', 'those',
]);

// Extract keywords from claim
export function extractKeywords(text) {
  const set = new Set();
  const keep = t => !STOPWORDS.has(t.toLowerCase());

  // Backticked tokens `...`
  const backticked = text.match(/`([^`]+)`/g);
  if (backticked) {
    for (const b of backticked) {
      const val = b.slice(1, -1).trim();
      if (val.length >= 3 && keep(val)) set.add(val);
    }
  }

  // File paths / names like foo.mjs or path/to/bar.ts
  const files = text.match(/[\w.-]+\/[^\s,;`()]+|[\w-]+\.[a-zA-Z0-9]{1,6}/g);
  if (files) {
    for (const f of files) {
      if (f.length >= 4 && keep(f)) set.add(f);
    }
  }

  // CamelCase identifiers, snake_case, UPPER_CASE, or alphanumeric tokens >= 4 chars
  // e.g. fooBar, FooBar, foo_bar, FOO_BAR, foo123. Common English stopwords dropped.
  const tokens = text.match(/\b[A-Za-z_][A-Za-z0-9_]{3,}\b/g);
  if (tokens) {
    for (const t of tokens) {
      if (keep(t)) set.add(t);
    }
  }

  return [...set];
}

// Run ripgrep + git log for identifiers on the target repo.
// count is decided per term: the hit count of the most distinctive keyword
// (the one with the fewest matches), not summed across keywords.
function runRipgrep(repoPath, keywords) {
  // Check if rg is available
  const check = spawnSync('rg', ['--version'], { encoding: 'utf8' });
  if (check.error || check.status !== 0) {
    return { ok: false, hits: [], count: 0 };
  }

  const allHits = [];
  const hitKeys = new Set();
  const pushHit = (file, line, text) => {
    const key = `${file}:${line}`;
    if (!hitKeys.has(key) && allHits.length < 5) {
      hitKeys.add(key);
      allHits.push({ file, line, text });
    }
  };

  let minCount = Infinity;
  // rg exits 0 on a match, 1 on none; a spawn error, timeout (signal) or exit 2 is a failed call
  const rgFailed = r => !!r.error || r.status === null || r.status > 1;
  let failed = false;

  for (const kw of keywords) {
    // Fixed string search, max-count 5 per file; attach top 5 hits overall
    let kwHits = 0;
    const res = spawnSync('rg', ['--fixed-strings', '--line-number', '--max-count', '5', '--', kw, repoPath], {
      encoding: 'utf8',
      timeout: grepMs(),
    });
    if (rgFailed(res)) failed = true;
    if (!res.error && res.status === 0 && res.stdout) {
      for (const line of res.stdout.trim().split('\n')) {
        if (!line) continue;
        // Output format: <file>:<line>:<text>
        const match = line.match(/^([^:]+):(\d+):(.*)$/);
        if (!match) continue;
        kwHits++;
        let f = match[1];
        if (f.startsWith(repoPath)) {
          f = f.slice(repoPath.length).replace(/^[/\\]+/, '');
        }
        pushHit(f, Number(match[2]), match[3].trim());
      }
    }

    // Total match count for this keyword:
    // rg --fixed-strings --count-matches <kw> <repoPath>
    let kwCount = null;
    const countRes = spawnSync('rg', ['--fixed-strings', '--count-matches', '--', kw, repoPath], {
      encoding: 'utf8',
      timeout: grepMs(),
    });
    if (rgFailed(countRes)) failed = true;
    if (!countRes.error && countRes.status === 0 && countRes.stdout) {
      kwCount = 0;
      for (const cl of countRes.stdout.trim().split('\n')) {
        const num = Number(cl.split(':').pop());
        if (!isNaN(num)) kwCount += num;
      }
    }
    if (kwCount === null) kwCount = kwHits;
    // Most distinctive term: fewest matches among terms that actually appear.
    // A 0-match keyword is absent from the repo and does not decide the count.
    if (kwCount > 0 && kwCount < minCount) minCount = kwCount;
  }

  const inGit = !!gitRoot(repoPath);
  // git log --grep hits: matching commits as hits, shape {file: <sha>, line: 0, text: <subject>}
  for (const kw of keywords) {
    const res = spawnSync('git', ['-C', repoPath, 'log', '--fixed-strings', `--grep=${kw}`, '--format=%H%x1f%s'], {
      encoding: 'utf8',
      timeout: grepMs(),
    });
    // a non-git repo path makes git log exit 128 every time: only a timeout or a failure inside a git repo counts
    if (res.error || res.status === null || (res.status !== 0 && inGit)) failed = true;
    if (!res.error && res.status === 0 && res.stdout) {
      for (const line of res.stdout.split('\n')) {
        if (!line) continue;
        const sep = line.indexOf('\x1f');
        if (sep < 0) continue;
        pushHit(line.slice(0, sep), 0, line.slice(sep + 1).trim());
      }
    }
  }

  if (failed) return { ok: false, hits: [], count: 0 };
  return { ok: true, hits: allHits.slice(0, 5), count: Number.isFinite(minCount) ? minCount : 0 };
}

// Main repoGrep function
export async function repoGrep(R) {
  const claimsPath = join(R.dir, 'claims-fact.json');
  if (!existsSync(claimsPath)) {
    throw new Error(`claims-fact.json missing in ${R.dir}`);
  }

  const claims = readJson(claimsPath);
  const out = [];

  for (const claim of claims) {
    const repoPath = resolveRepoPath(claim.scope, claim.scope === R.project ? claim.log : null);
    if (!repoPath) {
      out.push({
        ...claim,
        ungrepped: true,
      });
      continue;
    }

    // Skip a claim with a file:line citation
    if (FILE_LINE_RE.test(claim.claim)) {
      out.push({
        ...claim,
        grep: { hits: [], count: 0, generic: false },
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
      rgRes = runRipgrep(repoPath, keywords);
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

    const generic = rgRes.count >= 50;
    out.push({
      ...claim,
      grep: {
        hits: rgRes.hits,
        count: rgRes.count,
        generic,
      },
    });
  }

  writeJson(join(R.dir, 'claims-fact-grepped.json'), out);
  return 0;
}
