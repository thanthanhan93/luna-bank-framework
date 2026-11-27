// Collector for kind `session-role`: one row per tracked worker session role in .cache/role-map-worker-sessions. Used by: bin/feature/audit/collectors.mjs.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { readSessionRoles } from '../../../entity/role-map.mjs';

function sessionRoleRows(bank, now) {
  const week = isoWeek(new Date(now));
  return [...readSessionRoles(bank)]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([session, role]) => ({ kind: 'session-role', week, session, role }));
}

export default { kind: 'session-role', collect: ({ bank, now = Date.now() }) => sessionRoleRows(bank, now) };
