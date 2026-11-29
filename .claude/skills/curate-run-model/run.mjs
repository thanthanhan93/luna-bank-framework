#!/usr/bin/env node
// Run TLC model checks for the curate run lifecycle and verify code anchors.
import { createHash } from 'node:crypto';
import {
  createWriteStream, existsSync, mkdirSync, mkdtempSync,
  readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const SKILL_DIR = dirname(fileURLToPath(import.meta.url));
const TLA_DIR = join(SKILL_DIR, 'tla');
const REPO_ROOT = resolve(SKILL_DIR, '../../..');

const TLA2TOOLS = {
  version: 'v1.8.0',
  url: 'https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar',
  sha256: 'df7cef5d37bcca879817424c001696e07fd094d68a72690449af3045fd972469',
};

const JRE_RELEASE = 'jdk-21.0.13.1+2';
const JRE_TARGETS = {
  'darwin-arm64': {
    url: 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_aarch64_mac_hotspot_21.0.13.1_2.tar.gz',
    sha256: '848feb1906c7de79de4f8391636042193fbd46eff86e26299506c4656f62c260',
    javaRel: join(`${JRE_RELEASE}-jre`, 'Contents', 'Home', 'bin', 'java'),
  },
  'linux-x64': {
    url: 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_linux_hotspot_21.0.13.1_2.tar.gz',
    sha256: '18f44fab9065217f3ba61d0eef8a7b5f3c3713aa7293001b0d4ac10ede3850f0',
    javaRel: join(`${JRE_RELEASE}-jre`, 'bin', 'java'),
  },
};

const CHECKS = [
  {
    name: 'good:OneOpenRunPerProject',
    tla: 'CurateRunLifecycle.tla',
    cfg: 'CurateRunLifecycle_OpenRun.cfg',
    expected: 'HOLD',
  },
  {
    name: 'good:LockReclaimOnlyStale+StaleRunNeverPublished',
    tla: 'CurateRunLifecycle.tla',
    cfg: 'CurateRunLifecycle.cfg',
    expected: 'HOLD',
  },
  {
    name: 'variant:NoGateCheck',
    tla: 'CurateRunLifecycle_NoGateCheck.tla',
    cfg: 'CurateRunLifecycle_NoGateCheck.cfg',
    expected: 'VIOLATED:OneOpenRunPerProject',
  },
  {
    name: 'variant:ReclaimFresh',
    tla: 'CurateRunLifecycle_ReclaimFresh.tla',
    cfg: 'CurateRunLifecycle_ReclaimFresh.cfg',
    expected: 'VIOLATED:LockReclaimOnlyStale',
  },
  {
    name: 'variant:ApplyWithoutReady',
    tla: 'CurateRunLifecycle_ApplyWithoutReady.tla',
    cfg: 'CurateRunLifecycle_ApplyWithoutReady.cfg',
    expected: 'VIOLATED:StaleRunNeverPublished',
  },
];

const ANCHORS = [
  {
    file: 'bin/feature/curate/bg.mjs',
    label: 'bg.mjs gate running/ready checks',
    patterns: ['r.state === STATES.running', 'readyRuns(cacheDir, now)'],
  },
  {
    file: 'bin/feature/curate/driver.mjs',
    label: 'driver.mjs fg openRuns + takeLock + heartbeat refresh',
    patterns: [
      'openRuns(cacheDir).some(r => r.project === project && r.state === STATES.running)',
      "mode === 'fg' && (hasRunning || !takeLock(cacheDir))",
      'refreshLock(cacheDir, lock)',
    ],
  },
  {
    file: 'bin/infra/lock.mjs',
    label: 'lock.mjs live-holder/dead/stale guard + refreshLock',
    patterns: [
      'if (!dead && (holder !== null || age <= stale)) return false;',
      'export function refreshLock(',
    ],
  },
  {
    file: 'bin/entity/run-state.mjs',
    label: 'run-state.mjs staleness',
    patterns: ["now - s.at > cfg('curate.lock_stale_ms') ? STATES.failed : STATES.running"],
  },
  {
    file: 'bin/feature/curate/index.mjs',
    label: 'index.mjs ready refusal',
    patterns: ['state !== STATES.ready'],
  },
];

function cacheDir() {
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Caches', 'curate-run-model');
  }
  const base = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(base, 'curate-run-model');
}

function sha256File(path) {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

function verifySha256(path, expected, label) {
  const actual = sha256File(path);
  if (actual !== expected) {
    rmSync(path, { force: true });
    throw new Error(`${label} sha256 mismatch: expected ${expected}, got ${actual}`);
  }
}

async function downloadFile(url, dest) {
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`download failed (${res.status}) for ${url}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

async function ensureJar(dir) {
  const jarPath = join(dir, 'tla2tools.jar');
  if (!existsSync(jarPath)) {
    console.log(`Downloading tla2tools.jar ${TLA2TOOLS.version}...`);
    await downloadFile(TLA2TOOLS.url, jarPath);
  }
  verifySha256(jarPath, TLA2TOOLS.sha256, 'tla2tools.jar');
  return jarPath;
}

async function ensureJava(dir) {
  const key = `${process.platform}-${process.arch}`;
  const spec = JRE_TARGETS[key];
  if (!spec) {
    throw new Error(`Unsupported platform ${key}; supported: ${Object.keys(JRE_TARGETS).join(', ')}`);
  }
  const jreDir = join(dir, 'jre');
  const javaBin = join(jreDir, spec.javaRel);
  const marker = join(jreDir, '.sha256');

  if (existsSync(javaBin) && existsSync(marker) && readFileSync(marker, 'utf8').trim() === spec.sha256) {
    return javaBin;
  }

  rmSync(jreDir, { recursive: true, force: true });
  mkdirSync(jreDir, { recursive: true });
  const tgz = join(dir, 'jre.tar.gz');
  console.log(`Downloading Temurin JRE ${JRE_RELEASE} (${key})...`);
  await downloadFile(spec.url, tgz);
  verifySha256(tgz, spec.sha256, `Temurin JRE (${key})`);

  const tar = spawnSync('tar', ['-xzf', tgz, '-C', jreDir], { encoding: 'utf8' });
  rmSync(tgz, { force: true });
  if (tar.status !== 0) {
    throw new Error(`Failed to extract JRE: ${tar.stderr || tar.error?.message}`);
  }
  if (!existsSync(javaBin)) {
    throw new Error(`Extracted JRE missing java binary at ${javaBin}`);
  }
  writeFileSync(marker, `${spec.sha256}\n`);
  return javaBin;
}

function classifyTlcOutput(output) {
  const m = output.match(/Invariant\s+(\w+)\s+is violated/);
  if (m) return `VIOLATED:${m[1]}`;
  if (/Model checking completed\. No error has been found\./.test(output)) return 'HOLD';
  return 'ERROR';
}

function runTlc(javaBin, jarPath, check, showTraces) {
  const metaDir = mkdtempSync(join(tmpdir(), 'tlc-meta-'));
  try {
    const res = spawnSync(
      javaBin,
      ['-XX:+UseParallelGC', '-cp', jarPath, 'tlc2.TLC', '-deadlock', '-workers', '1', '-cleanup', '-metadir', metaDir, '-config', check.cfg, check.tla],
      { cwd: TLA_DIR, encoding: 'utf8', maxBuffer: 10 << 20 }
    );
    const out = `${res.stdout || ''}\n${res.stderr || ''}`;
    const actual = classifyTlcOutput(out);
    if (showTraces) {
      console.log(`\n=== ${check.name} (${check.tla} / ${check.cfg}) ===`);
      console.log(out.trim());
    }
    return { ...check, actual, pass: actual === check.expected, output: out };
  } finally {
    rmSync(metaDir, { recursive: true, force: true });
    for (const f of readdirSync(TLA_DIR)) {
      if (/_TTrace_\d+\.(tla|bin)$/.test(f)) rmSync(join(TLA_DIR, f), { force: true });
    }
  }
}

function checkAnchors() {
  const missing = [];
  for (const a of ANCHORS) {
    const full = join(REPO_ROOT, a.file);
    if (!existsSync(full)) {
      missing.push(`${a.label}: missing file ${a.file}`);
      continue;
    }
    const text = readFileSync(full, 'utf8');
    for (const pat of a.patterns) {
      if (!text.includes(pat)) {
        missing.push(`${a.label} (${a.file}): missing "${pat}"`);
      }
    }
  }
  return missing;
}

async function main() {
  const showTraces = process.argv.includes('--traces');
  const dir = cacheDir();
  mkdirSync(dir, { recursive: true });

  const jarPath = await ensureJar(dir);
  const javaBin = await ensureJava(dir);

  const results = CHECKS.map(c => runTlc(javaBin, jarPath, c, showTraces));
  const missingAnchors = checkAnchors();

  console.log('\nTLC Summary:');
  for (const r of results) {
    const tag = r.pass ? 'PASS' : 'FAIL';
    console.log(`  [${tag}] ${r.name} | expected=${r.expected} | actual=${r.actual}`);
  }

  if (missingAnchors.length > 0) {
    console.log('\nMODEL OUT OF DATE:');
    for (const m of missingAnchors) {
      console.log(`  - ${m}`);
    }
  } else {
    console.log('\nCode anchors: PASS (all 5 verified)');
  }

  const failed = results.some(r => !r.pass) || missingAnchors.length > 0;
  process.exit(failed ? 1 : 0);
}

main().catch(err => {
  console.error(`curate-run-model: ${err.message}`);
  process.exit(1);
});
