// 10 rounds: fresh [race-test] item, two processes (cwd = race worktrees) claim at the same instant.
import { spawn } from 'node:child_process';
import { create, search, jira } from './lib.mjs';
const W = '/Users/than.an/workspace/luna-bank-framework/.worktrees', bank = new URL('../../../../bin/bank.mjs', import.meta.url).pathname;
const go = (b, key, at) => new Promise(res => { const p = spawn('node', ['-e', `setTimeout(()=>{process.argv=['','','backlog','claim','${key}'];import('${bank}')},${at}-Date.now())`], { cwd: `${W}/race-jira-${b}`, env: process.env }); let o = ''; p.stdout.on('data', d => o += d); p.on('close', c => res({ b, c, o: o.trim() })); });
for (let r = 1; r <= 10; r++) {
  const { key } = await create(`[race-test] round ${r}`, 'race', ['project-luna-bank-framework', 'race-test']);
  const at = Date.now() + 1500, res = await Promise.all([go('a', key, at), go('b', key, at)]);
  const t0 = Date.now(); let labels; do { labels = (await jira('GET', `/rest/api/3/issue/${key}?fields=labels`)).fields.labels; } while (0);
  const wins = res.filter(x => x.c === 0).length;
  console.log(`r${r} ${key} a=${res[0].c}(${res[0].o}) b=${res[1].c}(${res[1].o}) wins=${wins}${wins > 1 ? ' DOUBLE' : wins < 1 ? ' NOWINNER' : ''} final=${labels.filter(l => /^(claim|taken)/.test(l)).join(',')}`);
}
