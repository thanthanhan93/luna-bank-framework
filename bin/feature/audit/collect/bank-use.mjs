// Collector for kind `bank-use`: one row per session in an ended week with its `bank search` calls and note reads (transcript scan: bin/feature/audit-bank-scan.mjs, loaded lazily).
import { basename } from 'node:path';
import { isoWeek } from '../../../entity/audit-history.mjs';
import { opencodeDbPath } from '../../../infra/opencode-db.mjs';

const rowOf = (platform, bank, noteRel, projectOf) => s => {
  const known = s.searches.filter(x => x.zero !== null);
  return {
    kind: 'bank-use', week: isoWeek(new Date(s.last)), platform, session: s.id, project: s.cwd ? projectOf(s.cwd) : '',
    searches: { calls: s.searches.length, known: known.length, zero: known.filter(x => x.zero).length },
    reads: s.reads.map(p => noteRel(bank, p)).filter(Boolean),
  };
};

export default {
  kind: 'bank-use',
  async collect({ bank, now, history, root, opencodeDb = opencodeDbPath() }) {
    const { claudeScan, opencodeScan, noteRel, projectOf } = await import('../../audit-bank-scan.mjs');
    const current = isoWeek(new Date(now)), written = new Set(history.filter(r => r.kind === 'bank-use').map(r => r.key));
    const skip = platform => (id, last) => written.has(`${platform}|${id}`) || isoWeek(new Date(last)) >= current;
    const claude = claudeScan({ bank, sinceMs: 0, root, skip: f => skip('claude-code')(basename(f.transcript_path, '.jsonl'), f.lastRecordTs || f.mtimeMs) });
    const oc = opencodeScan({ bank, sinceMs: 0, db: opencodeDb, skip: r => skip('opencode')(r.sid, r.last) });
    return [...claude.sessions.map(rowOf('claude-code', bank, noteRel, projectOf)), ...(oc?.sessions ?? []).map(rowOf('opencode', bank, noteRel, projectOf))];
  },
};
