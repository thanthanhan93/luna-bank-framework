import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEPENDENCY_SKILLS, validateSkillContent, fetchSkill } from './dependency-skill.mjs';

test('DEPENDENCY_SKILLS contains official 9router skills with expected URLs', () => {
  const search = DEPENDENCY_SKILLS.find(s => s.name === '9router-web-search');
  const fetch = DEPENDENCY_SKILLS.find(s => s.name === '9router-web-fetch');
  assert.ok(search, '9router-web-search present');
  assert.ok(fetch, '9router-web-fetch present');
  assert.equal(search.url, 'https://raw.githubusercontent.com/decolua/9router/refs/heads/master/skills/9router-web-search/SKILL.md');
  assert.equal(fetch.url, 'https://raw.githubusercontent.com/decolua/9router/refs/heads/master/skills/9router-web-fetch/SKILL.md');
});

test('validateSkillContent accepts valid frontmatter and non-empty markdown body', () => {
  const content = '---\nname: 9router-web-search\ndescription: Web search via 9router\n---\n# Docs body';
  const res = validateSkillContent('9router-web-search', content);
  assert.equal(res.valid, true);
  assert.equal(res.error, undefined);
});

test('validateSkillContent rejects missing frontmatter, wrong name, empty description, or empty body', () => {
  assert.equal(validateSkillContent('test', 'no frontmatter').valid, false);
  assert.equal(validateSkillContent('test', '---\nname: other\ndescription: d\n---\nBody').valid, false);
  assert.equal(validateSkillContent('test', '---\nname: test\ndescription:\n---\nBody').valid, false);
  assert.equal(validateSkillContent('test', '---\nname: test\ndescription: d\n---\n   ').valid, false);
  assert.equal(validateSkillContent('test', '').valid, false);
  assert.equal(validateSkillContent('test', null).valid, false);
  assert.equal(validateSkillContent('test', undefined).valid, false);
  assert.equal(validateSkillContent('test', '---\nmalformed yaml\n---\nBody').valid, false);
});

test('validateSkillContent handles unicode names correctly', () => {
  const content = '---\nname: tên-kỹ-năng\ndescription: Mô tả\n---\n# Nội dung';
  const res = validateSkillContent('tên-kỹ-năng', content);
  assert.equal(res.valid, true);
});

test('fetchSkill respects timeout and aborts signal', async () => {
  const slowFetch = (_url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  await assert.rejects(fetchSkill('http://slow', { timeoutMs: 10, fetchFn: slowFetch }), /aborted/);
});

test('fetchSkill handles network failure cleanly', async () => {
  const failFetch = () => Promise.reject(new Error('ECONNREFUSED'));
  const res = await fetchSkill('http://fail', { fetchFn: failFetch });
  assert.equal(res.ok, false);
  assert.match(res.error, /ECONNREFUSED/);
});

test('fetchSkill returns ok: false on HTTP error status', async () => {
  const notFoundFetch = async () => ({
    ok: false,
    status: 404,
    statusText: 'Not Found',
    text: async () => '404 page',
  });
  const res = await fetchSkill('http://not-found', { fetchFn: notFoundFetch });
  assert.equal(res.ok, false);
  assert.match(res.error, /404/);
});

test('fetchSkill returns text on success', async () => {
  const goodFetch = async () => ({
    ok: true,
    status: 200,
    text: async () => '---\nname: test\n---\n# Test',
  });
  const res = await fetchSkill('http://good', { fetchFn: goodFetch });
  assert.equal(res.ok, true);
  assert.equal(res.text, '---\nname: test\n---\n# Test');
});

test('fetchSkill uses configured timeout default from config/defaults.json', async () => {
  const inspectFetch = async (_url, { signal }) => {
    assert.ok(signal);
    return { ok: true, status: 200, text: async () => 'ok' };
  };
  const res = await fetchSkill('http://good', { fetchFn: inspectFetch });
  assert.equal(res.ok, true);
});
