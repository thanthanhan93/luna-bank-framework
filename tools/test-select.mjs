// Pure test-file selection from changed files and static-import graph.
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.[^'"]*)['"]/g;
export const TEST_ROOTS = ['bin', 'adapters', 'tools'];
const isTestFile = (f) => TEST_ROOTS.some((r) => f.startsWith(`${r}/`)) && f.endsWith('.test.mjs');
const isCodeFile = (f) => /\.(mjs|js|ts)$/.test(f);
const isDocsFile = (f) => /\.(md|txt)$/i.test(f);

export function parseImports(text) {
  const specs = [];
  for (const m of text.matchAll(IMPORT_RE)) specs.push(m[1]);
  return specs;
}

export function resolveSpec(from, spec) {
  const parts = from.split('/').slice(0, -1);
  for (const s of spec.split('/')) {
    if (s === '.') continue;
    if (s === '..') parts.pop();
    else parts.push(s);
  }
  return parts.join('/');
}

export function buildImportGraph(files) {
  const g = new Map([...files.keys()].map((f) => [f, []]));
  for (const [f, text] of files) {
    for (const spec of parseImports(text)) {
      const target = resolveSpec(f, spec);
      if (g.has(target) && target !== f && !g.get(f).includes(target)) g.get(f).push(target);
    }
  }
  return g;
}

function reachable(start, graph) {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of graph.get(cur) ?? []) {
      if (!seen.has(next)) stack.push(next);
    }
  }
  return seen;
}

export function selectTests(changed, graph, testFiles, files = new Map()) {
  if (!changed.length) return { files: [], reasons: new Map(), full: false, fullReason: '', docsOnly: true };
  const reasons = new Map();
  const add = (tf, why) => {
    if (!reasons.has(tf)) reasons.set(tf, []);
    if (!reasons.get(tf).includes(why)) reasons.get(tf).push(why);
  };
  const reachMap = new Map(testFiles.map((tf) => [tf, reachable(tf, graph)]));
  let hasNonDocs = false;

  for (const f of changed) {
    if (isTestFile(f)) {
      hasNonDocs = true;
      if (testFiles.includes(f)) add(f, 'changed test');
      continue;
    }
    if (isCodeFile(f)) {
      hasNonDocs = true;
      let matched = false;
      for (const tf of testFiles) {
        if (reachMap.get(tf).has(f)) {
          add(tf, `imports ${f}`);
          matched = true;
        }
      }
      if (!matched) {
        return { files: [], reasons, full: true, fullReason: `changed code file ${f} is not imported by any test`, docsOnly: false };
      }
      continue;
    }
    let matched = false;
    for (const tf of testFiles) {
      if (files.get(tf)?.includes(f)) {
        add(tf, `mentions ${f}`);
        matched = true;
        hasNonDocs = true;
      }
    }
    if (!matched && !isDocsFile(f)) {
      return { files: [], reasons, full: true, fullReason: `changed non-code file ${f}`, docsOnly: false };
    }
  }

  const selected = [...reasons.keys()].sort();
  return { files: selected, reasons, full: false, fullReason: '', docsOnly: selected.length === 0 && !hasNonDocs };
}

export function collectRepoFiles(root) {
  const files = new Map();
  const walk = (dir) => {
    let entries;
    try { entries = readdirSync(join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith('.mjs')) files.set(rel, readFileSync(join(root, rel), 'utf8'));
    }
  };
  for (const r of TEST_ROOTS) walk(r);
  const testFiles = [...files.keys()].filter(isTestFile).sort();
  return { files, testFiles };
}

export function changedFilesFromGit(root, base = 'origin/main') {
  const set = new Set();
  const diff = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { cwd: root, encoding: 'utf8' });
  for (const line of diff.split('\n')) {
    if (line.trim()) set.add(line.trim());
  }
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
  for (const line of status.split('\n')) {
    if (!line) continue;
    let p = line.slice(3);
    if (p.includes(' -> ')) p = p.split(' -> ').pop();
    p = p.replace(/^"|"$/g, '');
    if (p) set.add(p);
  }
  return [...set].sort();
}
