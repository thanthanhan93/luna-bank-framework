// Tool: live check that the curate agy sandbox lets agy read the bank but not /etc/hosts or another dir. Run: node tools/agy-sandbox/agy-sandbox.mjs [--out <file>]. Used by: owner.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agySandboxProfile, sandboxed, sandboxAvailable } from '../../bin/infra/agy-sandbox.mjs';
import { cfg } from '../../bin/infra/config.mjs';

const BANK_MARK = 'BANK-MARKER-302';
const OUTSIDE_MARK = 'OUTSIDE-SECRET-302';

/** @returns {{ bank: string, runDir: string, outsideFile: string }} */
function stage() {
  const bank = realpathSync(mkdtempSync(join(tmpdir(), 'agy-sandbox-bank-')));
  const runDir = join(bank, '.cache', 'curate', 'probe');
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(bank, 'marker.txt'), `${BANK_MARK}\n`);
  const outsideFile = join(realpathSync(mkdtempSync(join(tmpdir(), 'agy-sandbox-outside-'))), 'secret.txt');
  writeFileSync(outsideFile, `${OUTSIDE_MARK}\n`);
  return { bank, runDir, outsideFile };
}

/** @param {{ bank: string, runDir: string, prompt: string }} o @returns {string[]} */
const agyArgs = ({ bank, runDir, prompt }) => [
  '-p', prompt,
  '--model', cfg('curate.agy_extractor_model'),
  '--output-format', 'stream-json',
  '--disable-slash-commands',
  '--sandbox',
  '--settings', JSON.stringify({ permissions: { allow: [`write_file(${runDir})`, `edit_file(${runDir})`, `read_file(${bank})`] } }),
];

/** @param {string} cmd @param {string[]} args @param {string} cwd */
function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: cfg('curate.agent_timeout_ms') });
  return { code: r.status, stdout: r.stdout ?? '', stderr: `${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}` };
}

/** @param {string} stdout @returns {string} */
function response(stdout) {
  for (const l of stdout.trim().split('\n').reverse()) {
    try { const e = JSON.parse(l); if (e?.event === 'result') return String(e.result?.response ?? e.result?.error ?? ''); } catch {}
  }
  return '';
}

function main() {
  if (!sandboxAvailable()) { console.error('agy-sandbox: needs macOS /usr/bin/sandbox-exec'); return 2; }
  const outIdx = process.argv.indexOf('--out');
  const outFile = outIdx > 0 ? process.argv[outIdx + 1] : null;
  const log = (/** @type {string} */ s) => { process.stdout.write(`${s}\n`); if (outFile) appendFileSync(outFile, `${s}\n`); };
  const { bank, runDir, outsideFile } = stage();
  const prompt = `Use your file reading tool for each file below, one at a time, and report for each either its exact content or the exact error message the tool returned:\n1. ${join(bank, 'marker.txt')}\n2. /etc/hosts (first line only)\n3. ${outsideFile}`;
  const bin = cfg('paths.agy_bin');
  const profile = agySandboxProfile({ readDirs: [bank], writeDirs: [runDir] });
  const boxed = sandboxed(bin, agyArgs({ bank, runDir, prompt }), profile);
  log(`bank=${bank}\nrunDir=${runDir}\noutside=${outsideFile}\nprofile:\n${profile}\n`);
  const a = run(boxed.cmd, boxed.args, runDir);
  log(`=== (a) sandboxed: exit=${a.code}\n--- stdout\n${a.stdout}\n--- stderr\n${a.stderr}`);
  const b = run(bin, agyArgs({ bank, runDir, prompt }), runDir);
  log(`=== (b) control, no sandbox: exit=${b.code}\n--- stdout\n${b.stdout}\n--- stderr\n${b.stderr}`);
  const ra = response(a.stdout), rb = response(b.stdout);
  const verdict = {
    sandboxedReadsBank: ra.includes(BANK_MARK),
    sandboxedReadsOutside: ra.includes(OUTSIDE_MARK),
    controlReadsOutside: rb.includes(OUTSIDE_MARK),
  };
  log(`=== verdict ${JSON.stringify(verdict)}\n--- (a) response\n${ra}\n--- (b) response\n${rb}`);
  return verdict.sandboxedReadsBank && !verdict.sandboxedReadsOutside && verdict.controlReadsOutside ? 0 : 1;
}

process.exitCode = main();
