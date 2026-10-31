import { existsSync } from 'node:fs';
import { BANK, NO_BANK, ROOT } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { clip, cap } from '../infra/fs.mjs';
import { rulesOutput, indexOutput, skillsOutput, protocolOutput, glossaryOutput, OC_MAX } from '../feature/context.mjs';

export default {
  name: 'context',
  help: ['context rules [--global]', 'context index', 'context skills', 'context glossary', 'context protocol', 'context agent <role>'],
  needsBank: false,
  stdin: false,
  async run([sub, ...rest]) {
    if (sub === 'agent') {
      const role = rest[0];
      if (!['extractor', 'writer', 'drafter'].includes(role)) {
        console.error('usage: bank context agent <extractor|writer|drafter>');
        return 0;
      }
      if (!existsSync(BANK)) return 0;
      try {
        const { buildRolePrompt } = await import('../feature/curate/lib.mjs'); // cold flow helper: only the `agent` branch loads it, the hot `context` path imports no cold module
        process.stdout.write(cap(buildRolePrompt(role, ROOT)));
      } catch (e) { console.log(`bank: context agent ${role} failed: ${clip(e.message)}`); }
      return 0;
    }
    if (!['rules', 'index', 'skills', 'glossary', 'protocol'].includes(sub)) {
      console.error('usage: bank context <rules [--global] | index | skills | glossary | protocol | agent <role>>');
      return 0;
    }
    if (sub === 'rules' && !existsSync(BANK)) { console.log(NO_BANK); return 0; }
    if ((sub === 'protocol' || sub === 'glossary') && !existsSync(BANK)) return 0; // rules prints NO_BANK once; protocol and glossary are useless without a bank
    try {
      const p = project();
      if (sub === 'rules') {
        process.stdout.write((rest.includes('--global') ? cap(rulesOutput(p, true), OC_MAX) : cap(rulesOutput(p))));
      } else if (sub === 'glossary') process.stdout.write(cap(glossaryOutput()));
      else if (sub === 'protocol') process.stdout.write(cap(protocolOutput()));
      else if (sub === 'skills') process.stdout.write(cap(skillsOutput(p)));
      else process.stdout.write(cap(indexOutput(p)));
    } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
    return 0;
  },
};
