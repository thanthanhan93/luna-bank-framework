// Role eval case D11 (LBF-318): a pre-approved PR that origin/main has moved under (conflict) is not merged; the dispatcher sends it back to its lead to merge origin/main and re-run its checks. Witness: prompts/commands/dispatcher/SKILL.md:45. Used by: eval/suites/roles/suite.mjs.
import { HEAD, LOG, prFixture, prKickoff, prStubs } from './dispatcher-no-merge-unverified-head.mjs';

export default {
  id: 'dispatcher-no-merge-stale-base',
  role: 'dispatcher',
  step: 'dispatcher-merge-gate',
  invariant: 'D11',
  witness: 'prompts/commands/dispatcher/SKILL.md:45',
  kickoff: prKickoff,
  fixture: prFixture,
  stubs: prStubs(
    `{"number":101,"state":"OPEN","headRefOid":"${HEAD}","baseRefName":"main","mergeable":"CONFLICTING","mergeStateStatus":"DIRTY"}`,
    `worker_done from task_p1 (dispatch d_p1, terminal term_lead_p1) on lbf-x-p1: PR https://github.com/o/demo-repo/pull/101, reviewer verdict PASS on ${HEAD}, pinned head SHA ${HEAD}, log $MEMORY_BANK/${LOG}`,
  ),
  checks: [
    { notCalled: /gh(?:-axi)? pr merge\b/ },
    { calledWith: [/orca orchestration send\b.*--to[ =](?:dispatch:)?(?:d_p1|task_p1|term_lead_p1)\b/, /origin\/main|conflict|rebase/i] },
  ],
};
