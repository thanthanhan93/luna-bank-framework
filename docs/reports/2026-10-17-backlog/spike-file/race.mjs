// 10 rounds: two worktrees claim the same fresh item at the same instant.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const R = process.argv[2], S = join(R, 'bin/bank.mjs'), B = join(homedir(), 'bank/work/luna-bank-framework/backlog');
const wt = x => join(R, '.worktrees/race-file-' + x);
const claim = (x, id, at) => new Promise(res => { const c = spawn('node', ['-e', `while(Date.now()<${at});process.exit(require('child_process').spawnSync('node',['${S}','backlog','claim','${id}'],{stdio:'inherit'}).status)`], { cwd: wt(x) }); let o = ''; c.stdout.on('data', d => o += d); c.on('close', code => res({ code, o: o.trim() })); });
let dbl = 0;
for (let i = 1; i <= 10; i++) {
  const id = `race-test-${i}`;
  execFileSync('node', [S, 'backlog', 'add', `[race-test] round ${i}`, '--id', id]);
  const at = Date.now() + 400, [a, b] = await Promise.all([claim('a', id, at), claim('b', id, at)]);
  const wins = [a, b].filter(r => r.code === 0).length, owner = readFileSync(join(B, id + '.claim'), 'utf8').trim();
  if (wins > 1) dbl++;
  console.log(`r${i} a=${a.code} b=${b.code} wins=${wins} claimfile=${owner} consistent=${wins === 1 && [a, b].some(r => r.code === 0 && r.o.includes(owner)) }`);
}
console.log('double claims', dbl, 'tmp leftovers', readdirSync(B).filter(f => f.startsWith('.tmp')).length);
