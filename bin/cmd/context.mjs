import { existsSync } from 'node:fs';
import { BANK, NO_BANK, ROOT, project, clip, cap } from '../paths.mjs';
import { rulesOutput, indexOutput, protocolOutput, glossaryOutput, OC_MAX } from '../context.mjs';
import { buildRolePrompt } from '../curate-lib.mjs';
import { noopInBg } from '../util.mjs';

// Hook-facing subcommands: no-op inside a background-curate child (`agent` is a script input and runs before this).
const hook = noopInBg(async (sub, rest) => {
  if (!['rules', 'index', 'glossary', 'protocol'].includes(sub)) {
    console.error('usage: bank context <rules [--global] | index | glossary | protocol | agent <role>>');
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
    else process.stdout.write(cap(indexOutput(p)));
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
  return 0;
});

export default {
  name: 'context',
  help: ['context rules [--global]', 'context index', 'context glossary', 'context protocol', 'context agent <role>'],
  needsBank: false,
  stdin: false,
  async run([sub, ...rest]) {
    if (sub === 'agent') {
      const role = rest[0];
      if (!['extractor', 'writer', 'drafter'].includes(role)) {
        console.error('usage: bank context agent <extractor|writer|drafter>');
        return 1; // unlike the hook subcommands, `agent` is a script input: failure must be visible
      }
      if (!existsSync(BANK)) { console.error(`bank: context agent ${role} failed: no bank at ${BANK}`); return 1; }
      try {
        process.stdout.write(cap(buildRolePrompt(role, ROOT)));
      } catch (e) { console.error(`bank: context agent ${role} failed: ${clip(e.message)}`); return 1; }
      return 0;
    }
    return hook(sub, rest);
  },
};
