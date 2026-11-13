import { svgOf, page, panel, settledPanel, decPanel, label } from './lib.mjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT } from './lib.mjs';
const N = (id, x, y, w, h, t, s = [], k = 'proc', m = []) => ({ id, x, y, w, h, t, s, k, m });

// ============ 5. VERIFY + REPAIR ============
{
  const nodes = [
    // Execution pipeline
    N('rep1', 20, 20, 210, 62, 'repair #1 (pure code) [04]', ['JSON trailing cleanup, today date', 'prunes orphans (no merge dups)', 'repair.mjs:9-39'], 'proc', ['04']),
    N('vw', 260, 20, 220, 62, 'verify writer [04]', ['checks manifest schema,', 'claim IDs (no invent/dup/miss)'], 'dec', ['04']),
    N('vd', 510, 20, 220, 62, 'verify drafter [04]', ['checks drafts schema, layer, quote,', 'rejects duplicate draft targets!'], 'dec', ['04']),
    N('okk', 760, 20, 160, 62, 'both pass -> ready', ['status.json: ready', 'driver.mjs:281'], 'ok', ['03']),

    N('rw', 260, 130, 220, 62, 'retry writer (1x) [04]', ['only if writer has errors', 'prompt + error lines appended'], 'ext', ['04']),
    N('rd', 510, 130, 220, 62, 'retry drafter (1x) [04]', ['only if drafter has errors', 'merges duplicate draft targets!'], 'ext', ['04']),

    N('rep2', 385, 230, 230, 56, 'repair #2 (code)', ['runs before second verify pass'], 'proc', ['04']),
    N('v2', 385, 320, 230, 56, 'verify #2 [04]', ['re-checks modified role output'], 'dec', ['04']),
    N('fail', 385, 410, 230, 56, 'fail(verify) [04]', ['status failed; uncurated files', 'remain in log/ for next run'], 'bad', ['04']),

    // Right side: Checks classification
    N('ck1', 820, 110, 500, 44, 'Claim ID integrity: no invented, duplicate or lost claims', ['verify.mjs:98-115, 205-213'], 'ok'),
    N('ck2', 820, 165, 500, 44, 'Evidence standard: quote exists and cites verified source', ['verify.mjs:235-266 (not claim own line, has source:)'], 'ok'),
    N('ck3', 820, 220, 500, 44, 'Target valid & unique: rules/ or skills/; no duplicate targets', ['verify.mjs:221-224 (drafter fixes dups on retry)'], 'ok'),
    N('ck4', 820, 275, 500, 44, 'Frontmatter shape: note source is external, created, summary', ['verify.mjs:141-155'], 'ok'),

    N('rm1', 820, 340, 500, 44, 'Summary > 80 chars: downgraded to warning (clean-rules handles)', ['no longer fails verify!'], 'dec', ['04']),
    N('rm2', 820, 395, 500, 44, 'False receipt: downgraded to warning in summary.txt for audit', ['does not block run; logged for review'], 'dec', ['04']),
    N('rm3', 820, 450, 500, 44, 'DELETED: unitProblems & stale.mjs (updates mid-run missed)', ['no multi-stage edit checks'], 'bad', ['04']),
    N('rm4', 820, 505, 500, 44, 'DELETED: mergeDraftTargets & blame() regex', ['verify catches dups; drafter merges them cleanly'], 'bad', ['04']),
  ];

  const edges = [
    { a: 'rep1', b: 'vw' }, { a: 'vw', b: 'vd' }, { a: 'vd', b: 'okk', l: 'pass' },
    { a: 'vw', b: 'rw', l: 'writer error' },
    { a: 'vd', b: 'rd', l: 'drafter error' },
    { a: 'rw', b: 'rep2', via: [[370, 210]] }, { a: 'rd', b: 'rep2', via: [[620, 210]] },
    { a: 'rep2', b: 'v2' },
    { a: 'v2', b: 'okk', via: [[700, 348], [700, 51]], l: 'pass' },
    { a: 'v2', b: 'fail', l: 'fail' },
  ];

  const svg = svgOf({ w: 1350, h: 570, nodes, edges, raw: label(20, 14, 'Deterministic repair & verification pipeline (driver.mjs:174-201)') + label(820, 95, 'Check status in New Design') });
  page('verify.html', 'Curate Component: Repair & Verification Flow', svg, [
    settledPanel(['04']),
    panel('Role Output Repair vs Verify ([04])', [
      '<b>Code Repair</b>: only fixes pure mechanical syntax that needs zero semantic judgement &mdash; trailing garbage after JSON/code fences, missing <code>created: today()</code>, and orphan staged notes.',
      '<b>No Code Target Merging</b>: <code>mergeDraftTargets</code> was deleted from repair because heuristically merging code without model understanding is error-prone. Verify rejects duplicate draft targets, and the drafter resolves them cleanly on retry.',
      '<b>No Regex blame()</b>: verify checks writer and drafter independently, knowing exactly which role had errors.',
    ]),
    panel('Checks Downgraded or Removed', [
      '<b>Summary &gt; 80 chars</b>: only a stylistic preference; failing runs for 81 chars wastes expensive role output. Downgraded to warning; <code>clean-rules</code> handles later.',
      '<b>False receipts</b>: logged as warnings in <code>summary.txt</code> for auditability, rather than halting runs.',
      '<b>Unit edit checks (<code>unitProblems</code> &amp; <code>stale.mjs</code>)</b>: removed completely because in-flight log edits are accepted as missed.',
    ]),
    decPanel(['a', 'b', 'c']),
  ], 'Eliminates cross-role collateral respawns and fragile regex parsing by verifying each role independently after pure code repair.');
}

// ============ 6. STALE / DROP / CONFLICT ============
{
  const nodes = [
    // Lifecycle & Isolation
    N('iso', 20, 20, 340, 90, 'Simple File Handling [04]', ['Files stay in log/ during run (missed edits accepted)', 'or isolated in gitignored curating/', 'Safe collision suffix (<slug>-1.md)', 'Commit moves directly to archive/'], 'ok', ['04']),
    N('del_stale', 20, 140, 340, 80, 'stale.mjs DELETED [04]', ['87 lines of complex cascading drop code,', 'unitHash comparisons and hash snapshots', 'are completely removed from the codebase.'], 'bad', ['04']),
    N('del_up', 20, 250, 340, 80, 'unitProblems DELETED [04]', ['Duplicate checks across verify, apply,', 'commit and resume are deleted because', 'mid-run edits are accepted as missed.'], 'bad', ['04']),

    // Target Conflict Architecture
    N('sc', 400, 20, 320, 70, 'startCommit Recorded at Prep [03]', ['Bank git HEAD snapshot taken before', 'writer and drafter generate outcomes.'], 'store', ['03']),
    N('cs', 400, 120, 320, 80, 'changedSince(startCommit, target) [03]', ['Run at apply --show and apply --yes.', 'Detects if bank target was modified by', 'a live user session while run waited.'], 'dec', ['03']),
    N('drop_target', 400, 230, 320, 80, 'Drop ONLY Conflicting Outcome [03]', ['If target changed, drop ONLY that draft/note.', 'Staged file removed. Clean output receipt.', 'Does NOT drop unaffected outcomes!'], 'proc', ['03']),
    N('src_return', 400, 340, 320, 90, 'Source Files Stay in log/ (3B) [03]', ['Crucial: source files for dropped outcome', 'remain in log/ (suffix on clash)!', 'Next curate run reprocesses them against', 'the updated target. ZERO claim data loss!'], 'ok', ['03']),

    N('rm_keep', 400, 460, 320, 70, 'keepSrc Exception DELETED [03]', ['Old apply stamped logs even if one outcome', 'was dropped, permanently losing the claim.', 'Now eliminated: all-or-nothing per file.'], 'bad', ['03']),

    // Concurrency Rule
    N('one_run', 760, 20, 340, 90, 'Single Ready Run Invariant [03]', ['Only 1 ready run allowed across all projects.', 'Background curate pauses while a run waits.', 'Eliminates runs competing against each other', 'for the same targets!'], 'ok', ['03']),
    N('conc_case', 760, 140, 340, 100, 'Remaining Concurrency Case', ['Only concurrent scenario is: user / session', 'edits bank memory WHILE run is waiting.', 'Handled deterministically by changedSince', 'leaving source files in log/.'], 'store', ['03']),
  ];

  const edges = [
    { a: 'iso', b: 'del_stale' }, { a: 'del_stale', b: 'del_up' },
    { a: 'sc', b: 'cs' }, { a: 'cs', b: 'drop_target', l: 'target modified' },
    { a: 'drop_target', b: 'src_return' }, { a: 'src_return', b: 'rm_keep' },
    { a: 'one_run', b: 'conc_case' },
  ];

  const svg = svgOf({ w: 1140, h: 560, nodes, edges, raw: label(20, 14, 'Conflict resolution: simple file lifecycle + deterministic outcome rollback') });
  page('stale-drop.html', 'Curate Component: Conflict Resolution & Rollback Policy', svg, [
    settledPanel(['03', '04']),
    panel('Zero Data Loss (Policy 3B)', [
      'In the old design, if a log produced both note N and rule R, and note N had a target conflict, <code>keepSrc</code> would still stamp the log because rule R succeeded.',
      'Result: the claim behind note N was <b>permanently lost</b>.',
      'In the new design (3B): a log is only archived if <i>all</i> its outcomes are applied, declined, or skipped. If any outcome is dropped due to target conflict, the log file stays in <code>log/</code> and is reprocessed against the new target.',
    ]),
    panel('Elimination of stale.mjs', [
      'Source files remain in <code>log/</code> during the curate run; any updates made during the run are accepted as missed.',
      '<code>stale.mjs</code> (87 lines) and <code>unitProblems</code> across 4 files are deleted.',
      'Moving files at commit appends a collision suffix (<code>&lt;slug&gt;-1.md</code>), never overwriting.',
    ]),
    decPanel(['d']),
  ], 'Guarantees that target conflicts drop only the conflicting outcome without silently discarding unprocessed claims.');
}

// ============ 7. APPLY / COMMIT ============
{
  const nodes = [
    // Review Session
    N('sh', 20, 20, 250, 70, 'apply --show', ['displays drafts to user', 'checks changedSince(startCommit)', 'prints diffs vs current bank'], 'proc', ['03']),
    N('usr', 20, 120, 250, 60, 'user review: y / n / e', ['interactive in /curate review', 'user approves rules & skills'], 'ext'),
    N('yes', 20, 210, 250, 80, 'apply --yes', ['writes approved rules/skills to bank', 'promotes approved notes', 'records declined in decisions.jsonl', 'writes apply.json (authoritative receipt)'], 'proc'),

    N('rcpt', 310, 120, 260, 80, 'apply.json Receipt [04]', ['applied: [ {target, kind, status} ]', 'declined: [ ... ]', 'skipped: [ ... ]', 'dropped: [ {target, reason} ]'], 'store', ['04']),

    // Commit Session
    N('com', 610, 20, 280, 80, 'commit [01][03][04]', ['reads apply.json receipt', 'no undecided drafts (exit 1)', 'summary.txt present', 'determines file archive destination'], 'proc', ['04']),
    N('eval_f', 610, 130, 280, 80, 'Outcome Proof per File [04]', ['For each batch file in log/:', 'Did all outcomes resolve (applied,', 'declined, skipped, or noise)?'], 'dec', ['04']),

    N('to_arch', 930, 80, 270, 70, 'Move to log/archive/ [01][04]', ['mv log/<f> log/archive/<f>', 'Suffix on clash (<slug>-1.md)', 'Permanent read-only archive'], 'ok', ['01', '04']),
    N('to_log', 930, 180, 270, 70, 'Remain in log/ (3B) [03]', ['File stays in log/ as uncurated', 'Dropped outcome files re-curated', 'in future run automatically'], 'warn', ['03']),

    N('sync', 610, 240, 280, 80, 'bank sync (atomic commit)', ['1 commit: applied memory + archive moves', 'fails -> uncommitted, rerun commit', 'no inconsistent intermediate states!'], 'ok'),

    N('rm_stamp', 20, 320, 550, 70, 'DELETED: curated: hash stamps in log frontmatter [01]', ['File presence in log/ vs log/archive/ defines curate status.', 'No file rewriting required at commit time!'], 'bad', ['01']),
  ];

  const edges = [
    { a: 'sh', b: 'usr' }, { a: 'usr', b: 'yes' }, { a: 'yes', b: 'rcpt' },
    { a: 'rcpt', b: 'com', via: [[585, 160], [585, 60]] },
    { a: 'com', b: 'eval_f' },
    { a: 'eval_f', b: 'to_arch', l: 'all resolved' },
    { a: 'eval_f', b: 'to_log', l: 'any dropped' },
    { a: 'eval_f', b: 'sync' },
  ];

  const svg = svgOf({ w: 1240, h: 420, nodes, edges, raw: label(20, 14, 'Review, Apply & Commit flow (interactive session)') });
  page('apply-commit.html', 'Curate Component: Apply & Commit Architecture', svg, [
    settledPanel(['01', '03', '04']),
    panel('Authoritative Receipt Matching ([04])', [
      '<code>apply</code> records all decisions into <code>apply.json</code>. It no longer mutates <code>R.units</code> or removes units from memory.',
      '<code>commit</code> reads <code>apply.json</code> directly. Each file\'s claims are mapped to outcomes: if all outcomes are applied, declined, or skipped, the file moves directly to <code>log/archive/</code> with a collision suffix on clash (<code>&lt;slug&gt;-1.md</code>).',
      'If an outcome was dropped due to target changes, its source files stay in <code>log/</code> ([03]).',
    ]),
    panel('Single Atomic Bank Commit', [
      'Archiving files (moves directly to <code>archive/</code>) and writing new bank memory happen in the exact same git commit during <code>bank sync</code>.',
      'Eliminates the window where logs were stamped but sync failed.',
    ]),
  ], 'Connects user review directly to physical archival via the apply.json receipt.');
}

// ============ 8. CONCURRENCY ============
{
  const L = [180, 480, 800];
  const names = ['Background Curate', 'Live Session / User', 'Bank Storage'];
  let raw = '';
  names.forEach((n, i) => { raw += `<text class="t" x="${L[i]}" y="30" text-anchor="middle">${n}</text><line x1="${L[i]}" x2="${L[i]}" y1="40" y2="620" stroke="var(--strk)" stroke-dasharray="4 5"/>`; });

  const msg = (y, a, b, t, cls = '') => {
    const x1 = L[a], x2 = L[b];
    return `<line x1="${x1}" x2="${x2 + (x2 > x1 ? -4 : 4)}" y1="${y}" y2="${y}" class="e ${cls}" marker-end="url(#${cls.includes('x') ? 'arx' : 'ar'})"/><text class="el" x="${(x1 + x2) / 2}" y="${y - 5}" text-anchor="middle">${t}</text>`;
  };
  const note = (y, x, w, t, k = 'warn') => `<rect class="n ${k}" x="${x}" y="${y}" width="${w}" height="40" rx="6"/><text x="${x + w / 2}" y="${y + 16}" text-anchor="middle">${t[0]}</text><text class="s" x="${x + w / 2}" y="${y + 30}" text-anchor="middle">${t[1] || ''}</text>`;

  raw += note(50, 40, 280, ['Run 1 starts: startCommit = H0', 'files stay in log/ (or curating/) [04]'], 'proc');
  raw += msg(110, 0, 2, 'Extract -> Write & Draft for target T', 'd');
  raw += note(130, 40, 280, ['Run 1 reaches status: ready [03]', 'Gate pauses all new runs!'], 'ok');

  raw += note(190, 340, 280, ['Live session edits target T', 'Git commit H1 in bank'], 'warn');
  raw += msg(250, 1, 2, 'Live commit H1 modifies target T', '');

  raw += note(290, 40, 280, ['User runs /curate review for Run 1', 'apply --show inspects targets'], 'proc');
  raw += msg(350, 0, 2, 'check changedSince(H0, target T)', '');
  raw += msg(380, 2, 0, 'Target T changed! (H1 != H0)', 'x');

  raw += note(410, 40, 280, ['Outcome for T is dropped [03]', 'Other valid outcomes proceed!'], 'bad');
  raw += msg(470, 0, 2, 'apply --yes writes unaffected outcomes', '');
  raw += msg(520, 0, 2, 'commit: source log of T remains in log/', 'x');
  raw += msg(550, 0, 2, 'commit: other logs moved to log/archive/ (suffix)', '');
  raw += note(570, 40, 280, ['Next run reprocesses T\'s log against H1', 'Zero data loss! [03]'], 'ok');

  const svg = svgOf({ w: 980, h: 640, nodes: [], edges: [], raw });
  page('concurrency.html', 'Curate Concurrency: Single Ready Run & Safe Live-Edit Handling', svg, [
    settledPanel(['03', '04']),
    panel('Why Run Stacking is Completely Eliminated ([03])', [
      'In the old system, up to 5 ready runs could queue up across projects. When reviewed out of order, they constantly collided on the same note and rule targets.',
      'In the new system: <b>only 1 ready run can exist at a time</b>. Background curate stops creating runs whenever any run is ready.',
      'The next run only starts after the user has reviewed and committed the previous run, meaning it always starts from the latest bank commit.',
    ]),
    panel('Safe Live Session Interleaving', [
      'The only remaining concurrent interaction is between a background run waiting for review and a live developer session editing the bank.',
      '<code>changedSince(startCommit, target)</code> detects this accurately. The conflicting outcome is dropped, and its source files remain in <code>log/</code> to be re-curated against the new commit.',
      'Archiving files uses unique collision suffixes (<code>&lt;slug&gt;-1.md</code>), never overwriting existing files.',
    ]),
  ], 'Eliminates race conditions between curate runs and guarantees zero data loss during live bank editing.');
}

// ============ 9. INDEX ============
writeFileSync(join(OUT, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Curate: New Architecture & Design</title><style>
body{font:15px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;max-width:920px;margin:30px auto;padding:0 20px;background:#10141a;color:#e6e9ef}
a{color:#5aa9ff;text-decoration:none}a:hover{text-decoration:underline}
code{background:#26303c;padding:2px 6px;border-radius:4px;font-size:13px}
.card{background:#1a212b;border:1px solid #44505f;border-radius:8px;padding:16px 20px;margin:16px 0}
.badge{display:inline-block;background:#00b4d8;color:#fff;border-radius:12px;padding:2px 8px;font-weight:700;font-size:12px;margin-right:6px}
h1,h2,h3{color:#fff;margin-top:24px}
ul{padding-left:20px}li{margin:6px 0}
table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #44505f;padding:6px 10px;text-align:left;font-size:13px}th{background:#26303c}
.tag-new{background:#0e5a40;color:#2dc653;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:700}
.tag-rm{background:#5a1f26;color:#ff5d73;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:700}
</style></head><body>
<h1>Curate: New Simplified Architecture</h1>
<p style="font-size:16px;color:#9aa4b2">Interactive architecture diagrams &amp; component breakdown based on the settled decisions in <b>Wayfinder tickets 01 &ndash; 04</b> (branch <code>curate-simplify-map-1113</code>, 2026-11-13).</p>

<div class="card" style="border-left:4px solid #00b4d8">
  <h3 style="margin-top:0">The 4 Settled Wayfinder Decisions</h3>
  <ul>
    <li><span class="badge">01</span> <b>Log Eligibility</b>: No backlog item governs a log. Logs and stubs are eligible 4 hours after their own last write. Curated files move to <code>log/archive/</code> (read-only); the hash stamp is deleted.</li>
    <li><span class="badge">02</span> <b>Independent Stubs</b>: No log-stub pairing. Each log and non-noise stub is its own unit. The <code>liveTr</code> transcript-liveness hold is deleted.</li>
    <li><span class="badge">03</span> <b>Target Conflicts &amp; Concurrency</b>: Only 1 ready run at a time (<code>READY_CAP</code> removed). A changed target drops only that outcome; its source files return to <code>log/</code> to reprocess. No data loss.</li>
    <li><span class="badge">04</span> <b>Check Ownership &amp; Refined Safety</b>: Source files stay in <code>log/</code> during run (missed edits accepted; optional <code>curating/</code> gitignored in bank). File moves use safe collision suffixes (<code>&lt;slug&gt;-1.md</code>). Repair handles syntax; Verify rejects duplicate draft targets and drafter fixes them on 1 retry (<code>mergeDraftTargets</code> deleted). Commit moves directly to <code>archive/</code> based on <code>apply.json</code> receipt. <code>stale.mjs</code>, <code>unitProblems</code>, and <code>blame()</code> regex deleted.</li>
  </ul>
</div>

<h2>Architecture Diagrams</h2>
<div class="card">
  <ol style="font-size:15px;line-height:1.8">
    <li><a href="overview.html"><b>System Overview</b></a> &mdash; Complete end-to-end flow, directory isolation lifecycle, and state machine.</li>
    <li><a href="gate.html"><b>Gate &amp; Admission</b></a> &mdash; 7 sequential checks, single ready run invariant, and atomic lock.</li>
    <li><a href="prep.html"><b>Prep &amp; File Lifecycle</b></a> &mdash; 4h age selection, independent units, and simplified file handling.</li>
    <li><a href="driver.html"><b>Driver Pipeline</b></a> &mdash; Deterministic role progression, cost bounds ($5/call, $10/day), and single bounded retry.</li>
    <li><a href="verify.html"><b>Repair &amp; Verification</b></a> &mdash; Code repair, independent per-role verify, error downgrades, and blame-free retries.</li>
    <li><a href="stale-drop.html"><b>Conflict Resolution &amp; Rollback</b></a> &mdash; Elimination of <code>stale.mjs</code>, target-changed detection, and zero claim data loss (Policy 3B).</li>
    <li><a href="apply-commit.html"><b>Apply &amp; Commit</b></a> &mdash; Interactive user review, authoritative receipt matching, and single atomic git commit.</li>
    <li><a href="concurrency.html"><b>Concurrency Architecture</b></a> &mdash; Sequence diagram proving why ready run stacking is eliminated and how live edits are safely handled.</li>
    <li><a href="evidence-timeline.html"><b>Historical Evidence Timeline</b></a> &mdash; Timeline of failed run <code>20261113-055127</code> ($5.94) explaining why every failure point is solved.</li>
  </ol>
</div>

<h2>Deleted vs Added Components</h2>
<div class="card">
  <table>
    <tr><th>Component / Concept</th><th>Status</th><th>What Replaced It</th></tr>
    <tr><td><code>stale.mjs</code> (87 lines)</td><td><span class="tag-rm">DELETED</span></td><td>In-flight log edits accepted as missed ([04])</td></tr>
    <tr><td><code>unitProblems</code> (verify, apply, commit)</td><td><span class="tag-rm">DELETED</span></td><td>No multi-stage in-flight modification checking ([04])</td></tr>
    <tr><td><code>mergeDraftTargets</code> (in <code>repair.mjs</code>)</td><td><span class="tag-rm">DELETED</span></td><td>Verify catches duplicate targets; drafter fixes on retry ([04])</td></tr>
    <tr><td><code>curated: &lt;run&gt; &lt;hash12&gt;</code> stamp</td><td><span class="tag-rm">DELETED</span></td><td>File presence in <code>log/archive/</code> defines curated state ([01])</td></tr>
    <tr><td><code>pairUnits()</code> &amp; orphan tracking</td><td><span class="tag-rm">DELETED</span></td><td>Each file is an independent unit ([02])</td></tr>
    <tr><td><code>liveTr</code> transcript hold</td><td><span class="tag-rm">DELETED</span></td><td>Replaced by 4h own-age rule ([02])</td></tr>
    <tr><td><code>READY_CAP = 5</code></td><td><span class="tag-rm">DELETED</span></td><td>Strictly 1 ready run across all projects ([03])</td></tr>
    <tr><td><code>blame()</code> regex</td><td><span class="tag-rm">DELETED</span></td><td>Writer and drafter verified independently ([04])</td></tr>
    <tr><td>Dual format-retry &amp; verify respawn</td><td><span class="tag-rm">DELETED</span></td><td>Unified pipeline: code repair &rarr; verify &rarr; 1 retry ([04])</td></tr>
    <tr><td><code>keepSrc</code> partial-drop exception</td><td><span class="tag-rm">DELETED</span></td><td>Policy 3B: dropped outcomes leave source files in <code>log/</code> ([03])</td></tr>
    <tr><td>Summary &gt; 80 chars verify failure</td><td><span class="tag-rm">DOWNGRADED</span></td><td>Downgraded to warning; clean-rules formats later ([04])</td></tr>
    <tr><td>False receipt verify failure</td><td><span class="tag-rm">DOWNGRADED</span></td><td>Logged as warning in <code>summary.txt</code> for audit ([04])</td></tr>
    <tr><td>Collision suffix (<code>&lt;slug&gt;-1.md</code>)</td><td><span class="tag-new">NEW</span></td><td>Prevents overwriting files on archive or rollback ([04])</td></tr>
    <tr><td>Gitignore <code>work/*/log/curating/</code></td><td><span class="tag-new">NEW</span></td><td>Prevents mid-run sync from committing in-flight files ([04])</td></tr>
    <tr><td><code>work/&lt;p&gt;/log/archive/</code></td><td><span class="tag-new">NEW</span></td><td>Permanent read-only archive for curated logs ([01])</td></tr>
    <tr><td>Authoritative <code>apply.json</code> routing</td><td><span class="tag-new">NEW</span></td><td>Commit archives files directly from receipt proof ([04])</td></tr>
  </table>
</div>

<p style="color:#9aa4b2;font-size:13px">Generated by <code>build1.mjs</code> and <code>build2.mjs</code>. Standalone SVG &amp; responsive dark/light theme.</p>
</body></html>`);
console.log('built 5-8 + index');
