#!/usr/bin/env node
// Tool: report `test: <path> "<title>"` citations in docs/spec whose test file or test title does not exist. Run: node tools/spec-proven-by/spec-proven-by.mjs [specDir]. Used by: owner.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function* markdownFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* markdownFiles(p);
    else if (e.name.endsWith('.md')) yield p;
  }
}

function* citations(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const seg of lines[i].split('test: ').slice(1)) {
      const found = [];
      for (const m of seg.split('|')[0].matchAll(/([\w./-]+\.mjs)|"([^"]+)"/g)) {
        if (m[1]) found.push({ line: i + 1, path: m[1], titles: [] });
        else if (found.length) found.at(-1).titles.push(m[2]);
      }
      yield* found;
    }
  }
}

const escapeRe = str => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function testTitleMatchers(src) {
  const out = [];
  for (const m of src.matchAll(/^\s*(?:test|it|describe|T)(?:\.\w+)?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gm)) {
    const title = m[2].replace(/\\(.)/g, '$1');
    out.push(new RegExp(`^${title.split(/\$\{[^}]*\}/).map(escapeRe).join('.+')}$`));
  }
  return out;
}

export function checkSpecCitations(specDir, repoRoot = REPO_ROOT) {
  const problems = [];
  for (const file of markdownFiles(specDir)) {
    for (const c of citations(readFileSync(file, 'utf8'))) {
      const abs = join(repoRoot, c.path);
      const where = `${file.slice(repoRoot.length + 1)}:${c.line}`;
      if (!existsSync(abs)) { problems.push(`${where} missing file ${c.path}`); continue; }
      const src = readFileSync(abs, 'utf8');
      const matchers = testTitleMatchers(src);
      for (const raw of c.titles) {
        const t = raw.replace(/\\(.)/g, '$1');
        if (!matchers.some(re => re.test(t))) problems.push(`${where} title not in ${c.path}: "${t}"`);
      }
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkSpecCitations(resolve(process.argv[2] ?? join(REPO_ROOT, 'docs/spec')));
  for (const p of problems) console.log(p);
  process.exit(problems.length ? 1 : 0);
}
