// Curate sim: fixture log with `Open:` line -> idempotent promote to Jira. Fixture in $TMPDIR (not bank).
import { writeFileSync, readFileSync } from 'node:fs';
import { search, create } from './lib.mjs';
const f = `${process.env.TMPDIR || '/tmp'}/fixture-log.md`;
writeFileSync(f, '# Log fixture\n\nDone: x\nOpen: Stubs should not count toward CURATE_AT\n');
for (const l of readFileSync(f, 'utf8').split('\n').filter(l => l.startsWith('Open:'))) {
  const t = l.slice(5).trim(), hit = (await search('project = KAN')).find(i => i.fields.summary === t);
  console.log(hit ? `exists ${hit.key}` : `promoted ${(await create(t, `Promoted from log fixture. Source: ${f}`, ['project-luna-bank-framework'])).key}`);
}
