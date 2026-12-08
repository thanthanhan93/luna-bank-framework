// Tool: checks per-layer strict tsc error counts against the ratchet baseline. Run: node tools/strict-ratchet/strict-ratchet.mjs. Used by: CI.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_RATCHET = join(REPO_ROOT, 'tools/strict-ratchet/strict-ratchet.json');
const DEFAULT_CONFIG = 'tools/strict-ratchet/tsconfig.strict.json';
const TS_ERROR_RE = /^(.+?)\(\d+,\d+\): error TS\d+:/;

export function parseStrictErrors(output, layers) {
  const counts = Object.fromEntries(layers.map(layer => [layer, 0]));
  for (const line of output.split(/\r?\n/)) {
    const match = TS_ERROR_RE.exec(line);
    if (!match) continue;
    const normalized = match[1].replace(/\\/g, '/').replace(/^\.\//, '');
    const layer = layers.find(l => normalized.startsWith(`${l}/`));
    if (layer) counts[layer] += 1;
  }
  return counts;
}

export function compareRatchet(counts, ratchet) {
  const rows = Object.entries(ratchet).map(([layer, limit]) => {
    const actual = counts[layer] ?? 0;
    return { layer, actual, limit, delta: actual - limit, pass: actual <= limit };
  });
  return { ok: rows.every(r => r.pass), rows };
}

export function formatTable(rows) {
  const width = Math.max('layer'.length, ...rows.map(r => r.layer.length));
  const pad = (s, n) => String(s).padStart(n);
  const header = `${'layer'.padEnd(width)} | actual | ratchet | delta | status`;
  const sep = `${'-'.repeat(width)}-|--------|---------|-------|-------`;
  const body = rows.map(r => {
    const delta = r.delta > 0 ? `+${r.delta}` : String(r.delta);
    const status = r.pass ? 'ok' : 'FAIL';
    return `${r.layer.padEnd(width)} | ${pad(r.actual, 6)} | ${pad(r.limit, 7)} | ${pad(delta, 5)} | ${status}`;
  });
  return [header, sep, ...body].join('\n');
}

function runTsc(repoRoot, configRel) {
  const res = spawnSync(
    'npx',
    [
      '--yes',
      '-p', 'typescript@7.0.2',
      '-p', '@types/node@26.6.11',
      'sh', '-c',
      'tsc -p "$1" --strict --typeRoots "$(dirname "$(command -v tsc)")/../@types" --types node --pretty false',
      '_', configRel,
    ],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (res.error) throw res.error;
  const output = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
  if (res.status !== 0 && !/\(\d+,\d+\): error TS\d+:/.test(output)) {
    throw new Error(`tsc failed (exit ${res.status}):\n${res.stderr || res.stdout}`);
  }
  return output;
}

function main() {
  const ratchet = JSON.parse(readFileSync(DEFAULT_RATCHET, 'utf8'));
  const layers = Object.keys(ratchet);
  const output = runTsc(REPO_ROOT, DEFAULT_CONFIG);
  const counts = parseStrictErrors(output, layers);
  const { ok, rows } = compareRatchet(counts, ratchet);
  process.stdout.write(`${formatTable(rows)}\n`);
  if (!ok) {
    const failed = rows.filter(r => !r.pass).map(r => `${r.layer} (${r.actual} > ${r.limit})`).join(', ');
    process.stderr.write(`strict-ratchet failed: ${failed}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
