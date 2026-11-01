// Handoff entity: the one owner of the handoff doc path work/<p>/handoff/<name>.md (written by the /handoff skill, removed by `backlog done|drop`).
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';

export const handoffPath = (proj, name) => join(BANK, 'work', proj, 'handoff', name);

// Handoff file name to remove for an item of `proj`: the item's `Handoff:` line when it points inside this project's handoff dir,
// else `<claim>.md` (the claiming branch); '' for dir: keys and path tricks.
export const handoffName = (proj, handoffLine, claim) => {
  const own = handoffLine.match(/^work\/([^/]+)\/handoff\/([^/]+\.md)$/), via = own?.[1] === proj ? own[2] : '';
  return via || (claim && !claim.startsWith('dir:') && !claim.split('/').includes('..') ? `${claim}.md` : '');
};
