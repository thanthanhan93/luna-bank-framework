import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../infra/roots.mjs';
import { parse } from '../infra/frontmatter.mjs';

const AGENTS_DIR = join(ROOT, 'prompts', 'agents');
const EXPECTED = ['comment-sicko', 'dumbee', 'implementer', 'poteto-agent', 'researcher', 'reviewer', 'thermo-nuclear-reviewer', 'thinker'];

test('agents/*.md define the exact role set without pinned models', () => {
  const files = readdirSync(AGENTS_DIR).filter(f => f.endsWith('.md')).sort();
  const parsed = files.map(f => ({ file: f, ...parse(readFileSync(join(AGENTS_DIR, f), 'utf8')) }));

  for (const { file, fm } of parsed) assert.ok(fm, `${file}: missing frontmatter`);
  assert.deepEqual(parsed.map(a => /** @type {Record<string, unknown>} */ (a.fm).name).sort(), EXPECTED);

  for (const { file, fm } of parsed) {
    assert.ok(fm);
    assert.equal('model' in fm, false, `${file}: must not pin a model`);
    assert.match(String(fm.disallowedTools ?? ''), /\bAgent\b/, `${file}: disallowedTools must contain Agent`);
  }
});
