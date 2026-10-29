import { existsSync } from 'node:fs';
import { BANK, project, clip, cap } from '../paths.mjs';
import { rulesOutput, indexOutput, protocolOutput, glossaryOutput, OC_MAX } from '../context.mjs';

export default {
  name: 'context',
  help: ['context rules [--global]', 'context index', 'context glossary', 'context protocol'],
  needsBank: false,
  stdin: false,
  async run([sub, ...rest]) {
    if (!['rules', 'index', 'glossary', 'protocol'].includes(sub)) {
      console.error('usage: bank context <rules [--global] | index | glossary | protocol>');
      return 0;
    }
    if (sub === 'rules' && !existsSync(BANK)) { const { NO_BANK } = await import('../registry.mjs'); console.log(NO_BANK); return 0; }
    if ((sub === 'protocol' || sub === 'glossary') && !existsSync(BANK)) return 0; // rules prints NO_BANK once; protocol and glossary are useless without a bank
    try {
      const p = project();
      if (sub === 'rules') {
        process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
      } else if (sub === 'glossary') process.stdout.write(cap(glossaryOutput()));
      else if (sub === 'protocol') process.stdout.write(cap(protocolOutput()));
      else process.stdout.write(cap(indexOutput(p)));
    } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
    return 0;
  },
};
