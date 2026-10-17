// Fixture log with an `Open:` line -> promote to backlog (idempotent), print id.
import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const S = new URL('../../../../bin/bank.mjs', import.meta.url).pathname, f = `${process.env.TMPDIR || '/tmp'}/fixture-log.md`;
writeFileSync(f, '# log\nDone: x\nOpen: Stubs should not count toward CURATE_AT\n');
const t = (await import('node:fs')).readFileSync(f, 'utf8').split('\n'); 
t.forEach((l, i) => { const m = l.match(/^Open:\s*(.+)/); if (m) console.log(spawnSync('node', [S, 'backlog', 'add', m[1], '--project', 'luna-bank-framework', '--source', `log/fixture-log.md:${i + 1}`], { encoding: 'utf8' }).stdout.trim()); });
