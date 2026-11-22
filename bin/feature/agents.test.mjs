import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../infra/roots.mjs';
import { parse } from '../infra/frontmatter.mjs';

const AGENTS_DIR = join(ROOT, 'agents');
const EXPECTED = ['implementer', 'lead', 'researcher', 'reviewer', 'thinker'];

test('agents/*.md define the exact role set without pinned models', () => {
  const files = readdirSync(AGENTS_DIR).filter(f => f.endsWith('.md')).sort();
  const parsed = files.map(f => ({ file: f, ...parse(readFileSync(join(AGENTS_DIR, f), 'utf8')) }));

  for (const { file, fm } of parsed) assert.ok(fm, `${file}: missing frontmatter`);
  assert.deepEqual(parsed.map(a => a.fm.name).sort(), EXPECTED);

  for (const { file, fm, body } of parsed) {
    assert.equal('model' in fm, false, `${file}: must not pin a model`);
    if (file === 'lead.md') {
      assert.equal('disallowedTools' in fm, false, `${file}: must not set disallowedTools`);
      assert.equal('mode' in fm, false, `${file}: must not set mode`);
      assert.match(body, /worker-start/);
      assert.match(body, /never merge/i);
      assert.match(body, /did not write/);
    } else {
      assert.match(String(fm.disallowedTools ?? ''), /\bAgent\b/, `${file}: disallowedTools must contain Agent`);
      assert.equal(fm.mode, 'subagent', `${file}: mode must be subagent`);
    }
  }
});
