import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';
import { RUN_ID_ENV } from '../../bin/infra/detach.mjs';

export const RUN_TMP_PREFIX = 'bank-test-run-';
const RUN_ID_PATTERN = /(\d+)-(\d+)/;

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM';
  }
}

function psLines(args) {
  const r = spawnSync('ps', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) {
    throw new Error(`could not list processes: ps ${args.join(' ')}: ${r.error?.message || r.stderr?.trim() || `exit ${r.status}`}`);
  }
  return r.stdout.split('\n').filter((l) => l.trim());
}

function listProcs() {
  return psLines(['-A', '-ww', '-o', 'pid=,ppid=,command=']).map((line) => {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s(.*)$/);
    return m ? { pid: Number(m[1]), ppid: Number(m[2]), args: m[3].trim() } : null;
  }).filter((p) => p !== null);
}

function envReader() {
  if (process.platform === 'linux') {
    return (pid) => {
      try { return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').join(' '); } catch { return ''; }
    };
  }
  const withEnv = new Map();
  for (const line of psLines(['-A', '-E', '-ww', '-o', 'pid=,command='])) {
    const m = line.match(/^\s*(\d+)\s(.*)$/);
    if (m) withEnv.set(Number(m[1]), m[2]);
  }
  return (pid, args) => {
    const full = withEnv.get(pid) || '';
    return full.startsWith(args) ? full.slice(args.length) : full;
  };
}

function runIdOf(env) {
  const m = env.match(new RegExp(`(?:^|\\s)${RUN_ID_ENV}=(\\d+-\\d+)(?:\\s|$)`));
  return m ? m[1] : null;
}

function isNodeCommand(args) {
  return args.startsWith(process.execPath) || /^node(js)?$/.test(basename(args.split(/\s/)[0]));
}

function tmpRunIdsOf(args) {
  if (!isNodeCommand(args)) return [];
  return [...args.matchAll(new RegExp(`${RUN_TMP_PREFIX}(\\d+-\\d+)`, 'g'))].map((m) => m[1]);
}

function taggedProcs() {
  const envOf = envReader();
  return listProcs()
    .filter((p) => p.pid !== process.pid)
    .map((p) => ({ ...p, runIds: [runIdOf(envOf(p.pid, p.args)), ...tmpRunIdsOf(p.args)].filter((id) => id !== null) }))
    .filter((p) => p.runIds.length > 0);
}

/** Processes of one run: tagged with its id in the environment, or node processes naming its temp dir in their args. */
export function listRunProcs(runId) {
  return taggedProcs()
    .filter((p) => p.runIds.includes(runId))
    .map(({ pid, ppid, args }) => ({ pid, ppid, args }));
}

/** Processes of earlier runs whose test-run pid is gone. */
export function listStaleRunProcs(ownRunId) {
  const runnerAlive = (id) => isAlive(Number(id.match(RUN_ID_PATTERN)?.[1]));
  return taggedProcs()
    .filter((p) => p.runIds.every((id) => id !== ownRunId && !runnerAlive(id)))
    .map(({ pid, ppid, args }) => ({ pid, ppid, args }));
}

export function signalPids(pids, signal) {
  for (const pid of pids) {
    if (pid === process.pid) continue;
    try { process.kill(pid, signal); } catch {}
  }
}

/** SIGTERM each pid, wait up to waitMs for it to exit, SIGKILL the rest; returns once the pids are gone or a second waitMs passes. */
export function killPids(pids, waitMs) {
  const own = pids.filter((pid) => pid !== process.pid);
  signalPids(own, 'SIGTERM');
  waitGone(own, waitMs);
  signalPids(own.filter(isAlive), 'SIGKILL');
  waitGone(own, waitMs);
}

/** Polls until every pid is gone or waitMs passes; signals nothing. */
export function waitGone(pids, waitMs) {
  const deadline = Date.now() + waitMs;
  while (pids.some(isAlive) && Date.now() < deadline) pause(20);
}

/** Polls until no process of the run is left or graceMs passes; returns the survivors. */
export function waitForRunExit(runId, graceMs) {
  const deadline = Date.now() + graceMs;
  let left = listRunProcs(runId);
  while (left.length > 0 && Date.now() < deadline) {
    pause(100);
    left = listRunProcs(runId);
  }
  return left;
}
