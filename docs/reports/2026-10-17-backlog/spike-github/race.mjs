// 10-round claim race: node race.mjs  (run from spike worktree root)
import { spawn, execFileSync } from 'node:child_process';
const env = { ...process.env, GH_HOST: 'github.com' }, R = 'thanthanhan93/tasks';
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', env }).trim();
const claim = (wt, n) => new Promise(r => { let o = ''; const p = spawn('node', [`${process.cwd()}/bin/bank.mjs`, 'backlog', 'claim', n], { cwd: wt, env }); p.stdout.on('data', d => o += d); p.on('close', c => r({ c, o: o.trim() })); });
for (let i = 1; i <= 10; i++) {
  const url = gh('issue', 'create', '-R', R, '--title', `[race-test] round ${i}`, '--body', 'throwaway', '--label', 'project:luna-bank-framework'), n = url.split('/').pop();
  const [a, b] = await Promise.all(['a', 'b'].map(x => claim(`.worktrees/race-github-${x}`, n)));
  const cs = JSON.parse(gh('api', `repos/${R}/issues/${n}/comments`)).map(c => `${c.body}@${c.created_at}`);
  const lab = JSON.parse(gh('issue', 'view', n, '-R', R, '--json', 'labels')).labels.some(l => l.name === 'taken');
  console.log(`#${n} a=${a.c} b=${b.c} double=${a.c === 0 && b.c === 0} none=${a.c !== 0 && b.c !== 0} taken=${lab} | ${a.o} | ${b.o} | ${cs.join(' ; ')}`);
}
