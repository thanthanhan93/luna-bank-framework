#!/usr/bin/env node
// Agents suite runner: invokes scenario harness on eval/suites/agents. Used by: eval/run.mjs.
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runScenario } from '../../methods/scenario/scenario.mjs';

const suiteDir = dirname(fileURLToPath(import.meta.url));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await runScenario({ argv: process.argv.slice(2), suiteDir, suiteLabel: 'agents' });
  process.exit(res.ok ? 0 : 1);
}
