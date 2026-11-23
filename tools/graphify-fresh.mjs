#!/usr/bin/env node
// Check graphify-out/meta.json freshness against current git HEAD. Zero deps.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

export function isGraphFresh(cwd = process.cwd()) {
  let top;
  let head;
  try {
    top = git(cwd, ['rev-parse', '--show-toplevel']);
    head = git(cwd, ['rev-parse', 'HEAD']);
  } catch {
    return false;
  }
  if (!top || !head) return false;
  let meta;
  try {
    meta = JSON.parse(readFileSync(join(top, 'graphify-out', 'meta.json'), 'utf8'));
  } catch {
    return false;
  }
  return Boolean(meta && meta.ok === true && meta.head_sha === head);
}

const isEntry = () => {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href;
  } catch {
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
  }
};

if (isEntry()) {
  const ok = isGraphFresh(process.cwd());
  process.stdout.write(ok ? 'OK\n' : 'STALE\n');
  process.exit(ok ? 0 : 1);
}
