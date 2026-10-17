// node curate-sim.mjs <fixture-log>: promote `Open:` lines to issues (idempotent by title).
import { readFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
const R = process.env.BANK_BACKLOG_REPO || 'thanthanhan93/tasks', env = { ...process.env, GH_HOST: 'github.com' };
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', env }).trim();
const have = JSON.parse(gh('issue', 'list', '-R', R, '--state', 'all', '--limit', '200', '--json', 'number,title'));
for (const m of readFileSync(process.argv[2], 'utf8').matchAll(/^Open:\s*(.+?)\s*\(project (\S+)\)\s*$/gm)) {
  const hit = have.find(i => i.title === m[1]);
  if (hit) { console.log(`#${hit.number} exists`); continue; }
  const u = gh('issue', 'create', '-R', R, '--title', m[1], '--body', `Source: curate of ${process.argv[2].split('/').pop()}`, '--label', `project:${m[2]}`);
  gh('project', 'item-add', '1', '--owner', 'thanthanhan93', '--url', u); console.log(`#${u.split('/').pop()} created`);
}
