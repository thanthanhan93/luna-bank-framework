import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSkillContent, fetchSkill, DEPENDENCY_SKILLS } from './dependency-skill.mjs';

test('validateSkillContent accepts valid frontmatter and non-empty markdown body', () => {
  const content = '---\nname: 9router-web-search\ndescription: Web search via 9router\n---\n# Docs body';
  const res = validateSkillContent('9router-web-search', content);
  assert.equal(res.valid, true);
  assert.equal(res.error, undefined);
});

test('validateSkillContent rejects missing frontmatter, wrong name, empty description, or empty body', () => {
  assert.deepEqual(validateSkillContent('test', 'no frontmatter'), { valid: false, error: 'Missing markdown frontmatter' });
  assert.equal(validateSkillContent('test', '---\nname: other\ndescription: d\n---\nBody').valid, false);
  assert.deepEqual(validateSkillContent('test', '---\nname: test\ndescription:\n---\nBody'), { valid: false, error: 'Missing or empty skill description' });
  assert.deepEqual(validateSkillContent('test', '---\nname: test\ndescription: "   "\n---\nBody'), { valid: false, error: 'Missing or empty skill description' });
  assert.deepEqual(validateSkillContent('test', '---\nname: test\ndescription: d\n---\n   '), { valid: false, error: 'Empty markdown body' });
  assert.deepEqual(validateSkillContent('test', ''), { valid: false, error: 'Empty or non-string skill content' });
  assert.equal(validateSkillContent('test', null).valid, false);
  assert.equal(validateSkillContent('test', undefined).valid, false);
  assert.equal(validateSkillContent('test', '---\nmalformed yaml\n---\nBody').valid, false);
});

test('validateSkillContent rejects frontmatter that is not valid YAML', () => {
  for (const line of [
    'description: [unclosed',
    'description: {unclosed: a',
    'description: [a, b}',
    'description: [a] [b]',
    'description: ["a, b]',
    'description: "unclosed',
    "description: 'unclosed",
    'description: "closed" trailing',
    'description: "bad \\d escape"',
    'description: Use when: a colon splits the value',
    'description: `reserved` start',
    'description: d\nnot a mapping line',
    'description: d\n- stray item',
    'description: d\n\ttabbed: x',
    'description: d\nmetadata:\n  tags: [unclosed',
    'description: d\ntools:\n  - "unclosed',
    'description: d # comment\n  more text',
    'description: >-\n   Folded\n  outdented',
  ]) {
    const res = validateSkillContent('test', `---\nname: test\n${line}\n---\nBody`);
    assert.equal(res.valid, false, line);
    assert.match(/** @type {string} */ (res.error), /^Invalid YAML frontmatter: /, line);
  }
});

test('validateSkillContent accepts the YAML shapes real skills use', () => {
  for (const line of [
    'description: "Quoted: with a colon and \\"escapes\\""',
    "description: 'It''s quoted' # comment",
    "description: don't split a:b or http://x [here]",
    'description: |\n  Block: [text\n\n  "more',
    'description: >-\n  Folded: text',
    'description: d\nlicense:\n  Plain text on\n  the next lines',
    'description: Plain text\n  continued here',
    'description: d\n# comment\n\nallowed-tools: [Bash(git:*), "a, ]b", {k: v}]',
    'description: d\ntools:\n- Read\n- Bash(git:*)',
    'description: d\nmetadata:\n  author: x\n  hooks:\n    - name: a\n      run: "b"\n    - name: c',
    'description: d\ntools: [\n  a,\n  b\n  ]',
  ]) {
    assert.deepEqual(validateSkillContent('test', `---\nname: test\n${line}\n---\nBody`), { valid: true }, line);
  }
  assert.deepEqual(validateSkillContent('test', '---\r\nname: test\r\ndescription: d\r\n---\r\nBody'), { valid: true });
});

test('validateSkillContent handles unicode names correctly', () => {
  const content = '---\nname: tên-kỹ-năng\ndescription: Mô tả\n---\n# Nội dung';
  const res = validateSkillContent('tên-kỹ-năng', content);
  assert.equal(res.valid, true);
});

test('fetchSkill respects timeout and aborts signal', async () => {
  const slowFetch = /** @type {typeof fetch} */ (/** @type {unknown} */ ((/** @type {any} */ _url, /** @type {{ signal: AbortSignal }} */ { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  })));
  await assert.rejects(fetchSkill('http://slow', { timeoutMs: 10, fetchFn: slowFetch }), /aborted/);
});

test('fetchSkill handles network failure cleanly', async () => {
  const failFetch = () => Promise.reject(new Error('ECONNREFUSED'));
  const res = await fetchSkill('http://fail', { fetchFn: failFetch });
  assert.equal(res.ok, false);
  assert.match(/** @type {string} */ (res.error), /ECONNREFUSED/);
});

test('fetchSkill returns ok: false on HTTP error status', async () => {
  const notFoundFetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (async () => ({
    ok: false,
    status: 404,
    statusText: 'Not Found',
    text: async () => '404 page',
  })));
  const res = await fetchSkill('http://not-found', { fetchFn: notFoundFetch });
  assert.equal(res.ok, false);
  assert.match(/** @type {string} */ (res.error), /404/);

  const noStatusTextFetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (async () => ({ ok: false, status: 500 })));
  const noStatusText = await fetchSkill('http://err', { fetchFn: noStatusTextFetch });
  assert.equal(noStatusText.error, 'HTTP 500');
});

test('fetchSkill returns text on success', async () => {
  const goodFetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (async () => ({
    ok: true,
    status: 200,
    text: async () => '---\nname: test\n---\n# Test',
  })));
  const res = await fetchSkill('http://good', { fetchFn: goodFetch });
  assert.equal(res.ok, true);
  assert.equal(res.text, '---\nname: test\n---\n# Test');
});

test('DEPENDENCY_SKILLS: pinned names and urls', () => {
  assert.deepEqual(DEPENDENCY_SKILLS, [
    { name: '9router-web-search', url: 'https://raw.githubusercontent.com/decolua/9router/refs/heads/master/skills/9router-web-search/SKILL.md' },
    { name: '9router-web-fetch', url: 'https://raw.githubusercontent.com/decolua/9router/refs/heads/master/skills/9router-web-fetch/SKILL.md' },
  ]);
});
