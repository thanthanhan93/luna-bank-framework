// Pre-step for curate funnel: grep claims against repository code.
// Spec: docs/proposals/2026-10-24-curate-role-split.md / Task 14.
import { existsSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { cfg } from '../../infra/config.mjs';
import { gitMs } from '../../infra/git.mjs';
import { overviewPath } from '../../entity/note.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';

export const NO_REPO_PATH = 'no-repo-path';
// a claim whose most distinctive keyword matches this often is generic
const GENERIC_COUNT = 50;
const grepMs = () => cfg('timeouts.grep_ms');
const grepBufferBytes = () => cfg('limits.grep_buffer_bytes');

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

// Repo path of a project scope from its knowledge/<p>/overview.md ('' when it names none); `global` has no repo.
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
              }
            } catch {}
          }
        }
      }
    } catch {}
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
// hits: the 5 lines or commit subjects holding the most distinct keywords; ties keep rg order, files before commits.
function runRipgrep(repoPath, keywords) {
  // Check if rg is available
  const check = spawnSync('rg', ['--version'], { encoding: 'utf8' });
  if (check.error || check.status !== 0) {
    return { ok: false, hits: [], count: 0 };
  }

  const candidates = new Map();
  const addCandidate = (file, line, text) => {
    const key = `${file}:${line}`;
    if (!candidates.has(key)) candidates.set(key, { file, line, text, score: keywords.filter(k => text.includes(k)).length });
  };

  let minCount = Infinity;
  // rg exits 0 on a match, 1 on none; a spawn error, timeout (signal) or exit 2 is a failed call
  const rgFailed = r => !!r.error || r.status === null || r.status > 1;
  let failed = false;
  // node's 1 MB default buffer is too small for a repo with minified files; output past grep_buffer_bytes is a failed call
  const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: grepMs(), maxBuffer: grepBufferBytes() });

  const addRgLines = stdout => {
    for (const line of stdout.trim().split('\n')) {
      // Output format: <file>:<line>:<text>
      const match = line.match(/^([^:]+):(\d+):(.*)$/);
      if (!match) continue;
      let f = match[1];
      if (f.startsWith(repoPath)) {
        f = f.slice(repoPath.length).replace(/^[/\\]+/, '');
      }
      addCandidate(f, Number(match[2]), match[3].trim());
    }
  };
  const rgLines = (extra, kws) => run('rg', ['--fixed-strings', '--line-number', ...extra, '--max-columns', '300', '--max-columns-preview', ...kws.flatMap(k => ['-e', k]), '--', repoPath]);

  // one pass over the first 50 lines per file holding any keyword; long lines are cut to a preview so a minified file stays small
  const res = rgLines(['--max-count', '50'], keywords);
  if (rgFailed(res)) failed = true;
  if (!res.error && res.status === 0 && res.stdout) addRgLines(res.stdout);

  const counts = new Map();
  for (const kw of keywords) {
    // Total match count for this keyword:
    // rg --fixed-strings --count-matches <kw> <repoPath>
    let kwCount = 0;
    const countRes = run('rg', ['--fixed-strings', '--count-matches', '--', kw, repoPath]);
    if (rgFailed(countRes)) failed = true;
    if (!countRes.error && countRes.status === 0 && countRes.stdout) {
      for (const cl of countRes.stdout.trim().split('\n')) {
        const num = Number(cl.split(':').pop());
        if (!isNaN(num)) kwCount += num;
      }
    }
    // Most distinctive term: fewest matches among terms that actually appear.
    // A 0-match keyword is absent from the repo and does not decide the count.
    if (kwCount > 0 && kwCount < minCount) minCount = kwCount;
    counts.set(kw, kwCount);
  }

  // the per-file cap can hide the fact line below 50 lines of a common keyword: the rarest keywords are grepped uncapped too,
  // only when they are not generic, so this pass prints fewer than GENERIC_COUNT lines
  if (minCount < GENERIC_COUNT) {
    const rare = rgLines([], keywords.filter(k => counts.get(k) === minCount));
    if (rgFailed(rare)) failed = true;
    if (!rare.error && rare.status === 0 && rare.stdout) addRgLines(rare.stdout);
  }

  const inGit = !!gitRoot(repoPath);
  // git log --grep hits: matching commits as hits, shape {file: <sha>, line: 0, text: <subject>}
  for (const kw of keywords) {
    const res = run('git', ['-C', repoPath, 'log', '--fixed-strings', `--grep=${kw}`, '--format=%H%x1f%s']);
    // a non-git repo path makes git log exit 128 every time: only a timeout or a failure inside a git repo counts
    if (res.error || res.status === null || (res.status !== 0 && inGit)) failed = true;
    if (!res.error && res.status === 0 && res.stdout) {
      for (const line of res.stdout.split('\n')) {
        if (!line) continue;
        const sep = line.indexOf('\x1f');
        if (sep < 0) continue;
        addCandidate(line.slice(0, sep), 0, line.slice(sep + 1).trim());
      }
    }
  }

  if (failed) return { ok: false, hits: [], count: 0 };
  const hits = [...candidates.values()].sort((a, b) => b.score - a.score).slice(0, 5).map(({ file, line, text }) => ({ file, line, text }));
  return { ok: true, hits, count: Number.isFinite(minCount) ? minCount : 0 };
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
    const repoPath = resolveRepoPath(claim.scope);
    if (!repoPath) {
      // a project without a repo pointer is a gap verify reports; `global` has no repo by design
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

    const generic = rgRes.count >= GENERIC_COUNT;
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
