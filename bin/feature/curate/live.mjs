// Live sessions across the CLI sources, one owner (curate prep and the bg gate hold logs by it). Cold: the bg gate loads it lazily.
import { existsSync } from 'node:fs';
import { project } from '../../infra/git.mjs';
import { cfg } from '../../infra/config.mjs';
import * as claudeSource from '../../source/claude.mjs';

export function liveTranscripts(now = Date.now()) {
  const since = now - cfg('windows.transcript_fresh_ms'), ids = new Set(), projects = new Set(), byCwd = new Map();
  for (const c of claudeSource.recentTranscripts(since)) {
    ids.add(c.session_id);
    if (c.cwd && !byCwd.has(c.cwd)) byCwd.set(c.cwd, existsSync(c.cwd) ? project(c.cwd) : '');
    if (byCwd.get(c.cwd)) projects.add(byCwd.get(c.cwd));
  }
  return { ids, projects };
}
