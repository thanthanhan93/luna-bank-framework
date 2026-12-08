// Tool: runs property tests against broken parser copies to verify bug detection. Run: node tools/property-broken-demo/property-broken-demo.mjs. Used by: owner.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const CASES = [
  { test: 'bin/infra/frontmatter.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/frontmatter-parse.mjs' },
  { test: 'bin/infra/frontmatter.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/frontmatter-setfm.mjs' },
  { test: 'bin/infra/frontmatter.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/frontmatter-body.mjs' },
  { test: 'bin/infra/shell-parse.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/shell-parse-argv.mjs' },
  { test: 'bin/infra/shell-parse.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/shell-parse-flags.mjs' },
  { test: 'bin/infra/shell-parse.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/shell-parse-heredoc.mjs' },
  { test: 'bin/infra/shell-parse.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/shell-parse-ops.mjs' },
  { test: 'bin/entity/run.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/run-project.mjs' },
  { test: 'bin/entity/run.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/run-re.mjs' },
  { test: 'bin/entity/run.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/run-date.mjs' },
  { test: 'bin/entity/backlog.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/backlog-slug-idem.mjs' },
  { test: 'bin/entity/backlog.test.mjs', broken: 'tools/property-broken-demo/fixtures/broken-parsers/backlog-slug-len.mjs' },
];

const EXPECTED_PROPS = [
  'property: parse(setFm(body, kv)).fm deep-equals kv and preserves body',
  'property: setFm is idempotent',
  'property: bodyOf(t) === parse(t).body',
  'property: parse round-trips bracket and block string arrays',
  'property: splitCommandSegments round-trips single-command argv',
  'property: readFlag and hasFlag find flags placed anywhere in tokens',
  'property: splitCommandSegments extracts exact heredoc body',
  'property: splitCommandSegments splits operators and records op fields',
  'property: runProject recovers valid project name from stamp-project',
  'property: RUN_RE accepts newRunId-shaped ids',
  'property: runDate(runStamp(d)) recovers d within 1s',
  'property: slug is idempotent',
  'property: slug output matches ^ITEM_ID$ or is empty string',
  'property: slug length <= ID_MAX',
];

const caught = new Set();

for (const c of CASES) {
  const res = spawnSync(
    process.execPath,
    ['--test', '--test-reporter=spec', '--test-name-pattern=^property:', resolve(root, c.test)],
    {
      cwd: root,
      env: { ...process.env, BANK_PROP_OVERRIDE: resolve(root, c.broken) },
      encoding: 'utf8',
    },
  );
  const out = `${res.stdout || ''}\n${res.stderr || ''}`;
  const lines = out.split('\n');
  const failedProps = [...new Set(
    lines
      .filter(l => l.includes('✖ property:'))
      .map(l => l.replace(/^.*✖\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim()),
  )];
  const seedLines = lines
    .filter(l => l.includes('SEED='))
    .map(l => l.trim());
  for (const p of failedProps) caught.add(p);
  console.log(`[${c.broken}] exit=${res.status}`);
  for (const p of failedProps) console.log(`  FAIL ${p}`);
  for (const s of seedLines.slice(0, failedProps.length || 1)) console.log(`  ${s}`);
  if (res.status === 0) {
    console.error(`  ERROR: expected failure for ${c.broken}`);
  }
}

const missed = EXPECTED_PROPS.filter(p => !caught.has(p));
console.log(`\nCaught ${caught.size}/${EXPECTED_PROPS.length} properties.`);
if (missed.length) {
  console.error('Missed properties:', missed);
  console.error('Demo itself failed: a property survived its broken copy; exiting 2 (all-caught runs exit 1).');
  process.exitCode = 2;
} else {
  process.exitCode = 1;
}
