// Test helper: run `bank.mjs <args>` in a worker thread and block until it ends (about 20 ms against about 100 ms for a node spawn).
// A worker has its own module cache and env, so every call sees a fresh process. process.chdir is unsupported in a worker: process.cwd() is overridden.
// `input` is what the command reads from stdin (fs.readFileSync(0) is patched); os.homedir() follows env.HOME like a spawned node does.
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';

const WORKER = new URL('./inproc-worker.mjs', import.meta.url);

export function runInProc(script, args, { env, cwd, input = '' }) {
  const { port1, port2 } = new MessageChannel();
  const flag = new Int32Array(new SharedArrayBuffer(4));
  const w = new Worker(WORKER, { workerData: { script, args, cwd, input, port: port2, flag }, transferList: [port2], env, stdout: true, stderr: true });
  w.stdout.resume(); w.stderr.resume();
  Atomics.wait(flag, 0, 0);
  const m = receiveMessageOnPort(port1)?.message ?? { status: 1, stdout: '', stderr: 'inproc: worker ended without a result\n' };
  port1.close(); w.terminate();
  return m;
}
