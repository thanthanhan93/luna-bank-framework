// Pre-step for curate funnel: grep claims against repository code.
// Spec: docs/proposals/2026-10-24-curate-role-split.md / Task 14.
import { existsSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { BANK } from './paths.mjs';
import { readJson, writeJson } from './curate-lib.mjs';

const FILE_LINE_RE = /[\w./-]+\.\w+:\d+/;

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
      timeout: 2000,
    }).trim();
  } catch {
    return '';
  }
}

const bankDir = () => process.env.MEMORY_BANK || BANK;

// Resolve repo path from knowledge/<p>/overview.md or stub's cwd: line
export function resolveRepoPath(project, claimLog) {
  const b = bankDir();
  // 1. Try overview.md
  const overviewFile = join(b, 'knowledge', project, 'overview.md');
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
          // Match paths starting with / or ~/
          const matches = content.match(/(?:^|\s)(~?\/[^\s]+)/g);
          if (matches) {
            for (let m of matches) {
              m = expandHome(m.trim());
              try {
                if (existsSync(m) && statSync(m).isDirectory()) {
                  const root = gitRoot(m);
                  if (root) return root;
                  return m;
                }
              } catch {}
            }
          }
        }
      }
    } catch {}
  }

  // 2. If claim's log is a stub (contains -stub-), check cwd: line under work/<project>/log/<stub>
  if (claimLog && claimLog.includes('-stub-')) {
    const stubFile = join(b, 'work', project, 'log', claimLog);
    if (existsSync(stubFile)) {
      try {
        const text = readFileSync(stubFile, 'utf8');
        const cwdMatch = text.match(/^cwd:\s*(\S+)/m);
        if (cwdMatch) {
          const cwd = expandHome(cwdMatch[1]);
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

// Extract keywords from claim
export function extractKeywords(text) {
  const set = new Set();

  // Backticked tokens `...`
  const backticked = text.match(/`([^`]+)`/g);
  if (backticked) {
    for (const b of backticked) {
      const val = b.slice(1, -1).trim();
      if (val.length >= 3) set.add(val);
    }
  }

  // File paths / names like foo.mjs or path/to/bar.ts
  const files = text.match(/[\w.-]+\/[^\s,;`()]+|[\w-]+\.[a-zA-Z0-9]{1,6}/g);
  if (files) {
    for (const f of files) {
      if (f.length >= 4) set.add(f);
    }
  }

  // CamelCase identifiers, snake_case, UPPER_CASE, or alphanumeric tokens >= 4 chars
  // e.g. fooBar, FooBar, foo_bar, FOO_BAR, foo123
  const tokens = text.match(/\b[A-Za-z_][A-Za-z0-9_]{3,}\b/g);
  if (tokens) {
    for (const t of tokens) {
      // Exclude common English stop words if needed, but keeping alphanumeric >= 4 chars as brief says
      set.add(t);
    }
  }

  return [...set];
}

// Run ripgrep for identifiers on the target repo
function runRipgrep(repoPath, keywords) {
  // Check if rg is available
  const check = spawnSync('rg', ['--version'], { encoding: 'utf8' });
  if (check.error || check.status !== 0) {
    return { ok: false, hits: [], count: 0 };
  }

  const allHits = [];
  const hitKeys = new Set();
  let totalCount = 0;

  for (const kw of keywords) {
    // Fixed string search, max-count 5 per file or limit
    // Brief: "run rg --line-number --max-count 5 per identifier (fixed-string), attach top 5 hits overall and the total match count"
    // To get match count and top hits:
    // rg --fixed-strings --line-number -n --max-count 5 <kw> <repoPath>
    const res = spawnSync('rg', ['--fixed-strings', '--line-number', '--max-count', '5', kw, repoPath], {
      encoding: 'utf8',
      timeout: 10000,
    });
    if (res.error) continue;
    if (res.status === 0 && res.stdout) {
      const lines = res.stdout.trim().split('\n');
      for (const line of lines) {
        if (!line) continue;
        // Output format: /path/to/file:line:matched text
        // Or relative path if cwd is repoPath
        // Format: <file>:<line>:<text>
        const match = line.match(/^([^:]+):(\d+):(.*)$/);
        if (match) {
          totalCount++;
          let f = match[1];
          if (f.startsWith(repoPath)) {
            f = f.slice(repoPath.length).replace(/^[/\\]+/, '');
          }
          const itemKey = `${f}:${match[2]}`;
          if (!hitKeys.has(itemKey) && allHits.length < 5) {
            hitKeys.add(itemKey);
            allHits.push({
              file: f,
              line: Number(match[2]),
              text: match[3].trim(),
            });
          }
        }
      }
    }

    // Also get count of total matches for this keyword to accurately check 50+ matches
    // rg --fixed-strings --count-matches <kw> <repoPath>
    const countRes = spawnSync('rg', ['--fixed-strings', '--count-matches', kw, repoPath], {
      encoding: 'utf8',
      timeout: 10000,
    });
    if (!countRes.error && countRes.status === 0 && countRes.stdout) {
      const cLines = countRes.stdout.trim().split('\n');
      let kwCount = 0;
      for (const cl of cLines) {
        const parts = cl.split(':');
        const num = Number(parts[parts.length - 1]);
        if (!isNaN(num)) kwCount += num;
      }
      if (kwCount > totalCount) totalCount = kwCount;
    }
  }

  return { ok: true, hits: allHits.slice(0, 5), count: totalCount };
}

// Main repoGrep function
export async function repoGrep(R, ctx) {
  const claimsPath = join(R.dir, 'claims-fact.json');
  if (!existsSync(claimsPath)) {
    throw new Error(`claims-fact.json missing in ${R.dir}`);
  }

  const claims = readJson(claimsPath);
  const out = [];

  for (const claim of claims) {
    const repoPath = resolveRepoPath(R.project, claim.log);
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
