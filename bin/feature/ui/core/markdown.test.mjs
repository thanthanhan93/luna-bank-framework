import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PATH_RE, linkPaths, inline, render } from './markdown.mjs';

test('PATH_RE matches bank-layer paths and skips non-bank prefixes', () => {
  const matches = 'see rules/global/a.md and knowledge/p/note.md not docs/foo.md'.match(PATH_RE);
  assert.deepEqual(matches, ['rules/global/a.md', 'knowledge/p/note.md']);
});

test('linkPaths links only paths in the known set', () => {
  const known = new Set(['knowledge/p/note with space.md', 'work/p/backlog/item-1.md']);
  assert.equal(
    linkPaths('open work/p/backlog/item-1.md and rules/global/unknown.md', known),
    'open <a href="#work/p/backlog/item-1.md">work/p/backlog/item-1.md</a> and rules/global/unknown.md',
  );
  assert.equal(linkPaths('work/p/backlog/item-1.md'), 'work/p/backlog/item-1.md');
});

test('inline escapes HTML, links known paths, and formats code, bold, and http(s) links', () => {
  const known = new Set(['rules/global/a.md']);
  const out = inline('<b>hi</b> `x` **y** [site](https://example.com) rules/global/a.md', known);
  assert.equal(
    out,
    '&lt;b&gt;hi&lt;/b&gt; <code>x</code> <b>y</b> <a href="https://example.com" target=_blank rel=noopener>site</a> <a href="#rules/global/a.md">rules/global/a.md</a>',
  );
});

test('render formats frontmatter table, headings, lists, todo checkboxes, code blocks, and paragraphs', () => {
  const md = [
    '---',
    'status: ready',
    'ref: knowledge/p/a.md',
    '---',
    '# Heading',
    '',
    '- [ ] open task',
    '- [x] done task',
    '- plain item',
    '',
    '```',
    '<tag>',
    '```',
    '',
    'Paragraph text',
  ].join('\n');
  const html = render(md, new Set(['knowledge/p/a.md']));
  assert.match(html, /<table class=fm><tr><td>status<\/td><td>ready<\/td><\/tr><tr><td>ref<\/td><td><a href="#knowledge\/p\/a\.md">knowledge\/p\/a\.md<\/a><\/td><\/tr><\/table>/);
  assert.match(html, /<h2>Heading<\/h2>/);
  assert.match(html, /<ul><li class="td td-open"><span class=cb>☐<\/span><span class=tt>open task<\/span><\/li>/);
  assert.match(html, /<li class="td td-done"><span class=cb>☑<\/span><span class=tt>done task<\/span><\/li>/);
  assert.match(html, /<li>plain item<\/li><\/ul>/);
  assert.match(html, /<pre>&lt;tag&gt;\n<\/pre>/);
  assert.match(html, /<p>Paragraph text<\/p>/);
});
