// Collector for kind `context-size`: the `bank check` sizes row per scope; check.mjs loads lazily.
import { execFileSync } from 'node:child_process';
import { cfg } from '../../../infra/config.mjs';
import { realOrSelf } from '../../../infra/fs.mjs';
import { BANK } from '../../../infra/roots.mjs';

/** @param {string} bank */
function readSizes(bank) {
  const checkUrl = new URL('../../bank/check.mjs', import.meta.url).href;
  const script = `import { checkData } from ${JSON.stringify(checkUrl)}; process.stdout.write(JSON.stringify(checkData(true).sizes));`;
  const raw = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, MEMORY_BANK: bank },
    encoding: 'utf8',
    timeout: cfg('timeouts.git_long_ms'),
  });
  return /** @type {Array<{ scope: string, rules: number, index: number, lines: number, skills: number, session: number }>} */ (JSON.parse(raw));
}

export default {
  kind: 'context-size',
  /** @param {{ bank?: string }} [opts] */
  async collect({ bank } = {}) {
    const warn = cfg('context.total_warn_chars');
    let sizes;
    if (bank && realOrSelf(bank) !== realOrSelf(BANK)) {
      sizes = readSizes(bank);
    } else {
      const { checkData } = await import('../../bank/check.mjs');
      sizes = checkData(true).sizes;
    }
    return sizes.map(({ scope, rules, index, lines, skills, session }) => ({
      kind: 'context-size',
      scope,
      rules,
      works: 0,
      index,
      lines,
      skills,
      total: rules + index + skills,
      session,
      warn,
    }));
  },
};
