import { svgOf, page, panel, tablePanel, settledPanel, decPanel, label, lane, timelineSvg } from './lib.mjs';
const N = (id, x, y, w, h, t, s = [], k = 'proc', m = []) => ({ id, x, y, w, h, t, s, k, m });

// ============ 1. OVERVIEW ============
{
  const nodes = [
    // Top: Trigger & Gate
    N('hook', 30, 50, 190, 62, 'hook / adapter', ['bank curate-bg (--quiet)', 'bg.mjs:1,101'], 'ext'),
    N('gate', 260, 50, 200, 62, 'gate() [03]', ['Blocks if ANY ready run exists', '4h age, bg.mjs:39-56'], 'dec', ['03']),
    N('lock', 500, 50, 180, 62, 'takeLock bg.lock', ['mkdir, stale 2 h', 'lock.mjs:9,6'], 'store'),
    N('bgrun', 720, 50, 210, 62, 'detached child', ['runChain loop, bg.mjs:64', 'token = lock owner'], 'proc'),
    N('skill', 30, 140, 190, 62, '/curate review', ['bank curate apply/commit', 'interactive session'], 'ext'),
    N('drive', 260, 140, 200, 62, 'drive.mjs (manual)', ['reuses ready run or probes lock', 'drive.mjs:53,78-87'], 'proc'),
    N('drv', 970, 95, 200, 62, 'runDriver()', ['driver.mjs:221', '1 run per call'], 'proc'),

    // Middle: One Run Pipeline
    N('prep', 30, 290, 160, 70, 'prep [01][02][04]', ['4h age, NO pairing', 'files in log/ (or curating/)'], 'proc', ['01', '02', '04']),
    N('ext', 225, 290, 140, 70, 'extractor', ['haiku, low, single unit', 'runner.mjs:16'], 'ext', ['02']),
    N('val', 395, 290, 140, 70, 'validate', ['checks schema lines', 'driver.mjs:131'], 'proc'),
    N('gi', 565, 290, 150, 70, 'grep + inputs', ['claims-*.json, rules.json', 'driver.mjs:152'], 'proc'),
    N('wri', 745, 250, 160, 62, 'writer', ['sonnet low, 600 s', 'facts -> notes'], 'ext'),
    N('dra', 745, 335, 160, 62, 'drafter', ['sonnet, 600 s', 'lessons -> rules/skills'], 'ext'),
    N('rep', 935, 290, 160, 70, 'repair (code) [04]', ['JSON cleanup, created date', 'prunes orphans (no merge dups)'], 'proc', ['04']),
    N('ver', 1125, 290, 160, 70, 'verify (per role) [04]', ['independent checks; dups rejected', '1 retry (drafter merges dups)'], 'dec', ['04']),
    N('rcpt', 1315, 290, 150, 70, 'status: ready [03]', ['Max 1 ready run at a time', 'ready waits for review'], 'ok', ['03']),

    // Bottom: Review & Commit
    N('show', 30, 480, 180, 64, 'apply --show [03]', ['checks changedSince(startCommit)', 'drops conflict, source stays in log/'], 'proc', ['03']),
    N('user', 245, 480, 150, 64, 'user: y / n / e', ['approves rules & skills', 'inspects report'], 'ext'),
    N('yes', 430, 480, 180, 64, 'apply --yes', ['writes approved rules/skills', 'promotes notes; writes apply.json'], 'proc'),
    N('com', 645, 480, 200, 64, 'commit [01][03][04]', ['reads apply.json receipt', 'suffix on clash -> log/archive/'], 'ok', ['01', '04']),
    N('sync', 880, 480, 150, 64, 'bank sync', ['1 atomic bank commit', 'commit.mjs:166'], 'proc'),

    // Storage Layers
    N('cur', 30, 670, 240, 120, 'work/<p>/log/ [01][04]', ['Files stay in log/ during run', '(missed in-flight edits accepted)', 'Or optional gitignored curating/', 'Safe collision suffix (<slug>-1.md)'], 'store', ['01', '04']),
    N('arch', 300, 670, 240, 120, 'work/<p>/log/archive/ [01]', ['Permanent read-only archive', 'Direct move at commit once', 'all outcomes are resolved', 'Safe suffix on clash (<slug>-1.md)'], 'store', ['01']),
    N('cache', 570, 670, 310, 120, 'cache run dir (.cache/curate/<run>/)', ['status.json  units.json  roles.jsonl', 'batch-k.json  claims-*.json', 'writer/manifest.json  drafts.json', 'apply.json (receipt)  summary.txt'], 'store'),
    N('bank', 910, 670, 310, 120, 'bank durable memory', ['knowledge/<scope>/<slug>.md (notes)', 'rules/<scope>/<slug>.md (rules)', 'skills/<scope>/<name>/SKILL.md (skills)', 'curate/decisions.jsonl (declines/skips)'], 'store'),

    // State machine
    N('s1', 1250, 590, 100, 36, 'running', [], 'warn'),
    N('s2', 1380, 590, 100, 36, 'ready [03]', ['max 1'], 'ok', ['03']),
    N('s3', 1380, 710, 100, 36, 'reviewed', ['committed'], 'ok'),
    N('s4', 1250, 710, 100, 36, 'failed', ['unresolved stay'], 'bad'),
  ];

  const edges = [
    { a: 'hook', b: 'gate' }, { a: 'gate', b: 'lock', l: 'passes all 7' }, { a: 'lock', b: 'bgrun', l: 'spawn' },
    { a: 'bgrun', b: 'drv', via: [[950, 81]] },
    { a: 'skill', b: 'drive' }, { a: 'drive', b: 'show', l: 'user review' },
    { a: 'drv', b: 'prep', via: [[1070, 220], [110, 220]], l: 'steps' },
    { a: 'prep', b: 'ext' }, { a: 'ext', b: 'val' }, { a: 'val', b: 'gi' },
    { a: 'gi', b: 'wri', via: [[725, 281]] }, { a: 'gi', b: 'dra', via: [[725, 366]] },
    { a: 'wri', b: 'rep', via: [[920, 281], [920, 305]] }, { a: 'dra', b: 'rep', via: [[920, 366], [920, 345]] },
    { a: 'rep', b: 'ver' }, { a: 'ver', b: 'rcpt', l: 'pass' },
    { a: 'ver', b: 'wri', d: true, x: true, via: [[1200, 260], [825, 260]], l: '1 retry if writer errors' },
    { a: 'rcpt', b: 'show', via: [[1390, 430], [120, 430]], l: 'ready for user review' },
    { a: 'show', b: 'user' }, { a: 'user', b: 'yes' }, { a: 'yes', b: 'com' }, { a: 'com', b: 'sync' },

    // Storage interactions
    { a: 'prep', b: 'cur', d: true, l: 'read batch from log/' },
    { a: 'com', b: 'arch', d: true, l: 'move to archive/ (suffix)' },
    { a: 'com', b: 'bank', d: true, via: [[800, 600], [950, 650]], l: 'atomic commit' },

    // State transitions
    { a: 's1', b: 's2', l: 'verify ok' },
    { a: 's2', b: 's3', l: 'commit' },
    { a: 's1', b: 's4', via: [[1270, 670]], l: 'retry failed' },
    { a: 's4', b: 'cur', d: true, rm: true, via: [[1250, 780], [280, 780]], l: 'unresolved files stay in log/' },
  ];

  const raw = lane(10, 20, 1480, 190, 'A  trigger / gate / lock  (only 1 ready run allowed across all projects)') +
    lane(10, 230, 1480, 170, 'B  one run execution  (files in log/, missed edits accepted; code repair -> verify -> 1 retry)') +
    lane(10, 420, 1100, 180, 'C  interactive review & commit  (atomic apply.json receipt & safe archive suffix)') +
    lane(10, 620, 1220, 190, 'D  storage lifecycle: log/ -> log/archive/ (with collision suffix <slug>-1.md)') +
    lane(1240, 540, 250, 270, 'E  run state machine');

  const svg = svgOf({ w: 1500, h: 840, nodes, edges, raw });
  page('overview.html', 'Curate: New Architecture Overview', svg, [
    settledPanel(['01', '02', '03', '04']),
    panel('Source File Lifecycle (Refined Safety Rules)', [
      '<b>1. Waiting</b>: sitting in <code>work/&lt;p&gt;/log/</code>. Eligible 4 hours after its own last update, regardless of backlog items ([01]).',
      '<b>2. Curating</b>: files stay in <code>log/</code> during the run; updates made during the run are accepted as missed ([04]). If an implementation isolates in <code>curating/</code>, it is gitignored in <code>$MEMORY_BANK/.gitignore</code> to prevent premature bank commit.',
      '<b>3. Commit</b>: reads <code>apply.json</code> receipt. If all outcomes applied/declined/skipped &rarr; moved to <code>log/archive/</code> (read-only) with collision suffix on clash (<code>&lt;slug&gt;-1.md</code>) ([01][04]). If any outcome dropped &rarr; stays in <code>log/</code> ([03]).',
      '<b>4. Collision Safety</b>: moving a file never overwrites; appends a unique suffix (<code>&lt;slug&gt;-1.md</code>) on clash ([04]).',
    ]),
    panel('What Was Eliminated', [
      '<code>stale.mjs</code> (87 lines) &amp; <code>unitProblems</code> checks at 3 stages: deleted ([04]).',
      'Body hash tracking (<code>unitHash</code> in <code>units.json</code>) &amp; <code>curated: &lt;run&gt; &lt;hash12&gt;</code> stamp: deleted ([01][04]).',
      'Log-stub unit pairing (<code>pairUnits</code>) &amp; <code>liveTr</code> transcript hold: deleted ([02]).',
      '<code>READY_CAP = 5</code>: replaced by "any ready run blocks new runs" ([03]).',
      'Heuristic <code>mergeDraftTargets</code> in code: deleted; verify catches duplicate targets and drafter fixes on retry ([04]).',
      'Regex <code>blame()</code> &amp; dual format-retry paths: replaced by clean per-role verify + 1 retry ([04]).',
      '<code>keepSrc</code> partial-drop data loss: deleted ([03]).',
    ]),
    decPanel(['a', 'b', 'c', 'd']),
  ], 'Complete system architecture after Wayfinder tickets 01-04 (2026-11-13). Replaces fragile hashes and multi-stage duplicate checks with physical directory isolation.');
}

// ============ 2. GATE ============
{
  const nodes = [
    N('t', 20, 20, 190, 56, 'curate-bg called', ['hook/adapter, bg.mjs:101'], 'ext'),
    N('isbg', 250, 20, 190, 56, 'isBg() ?', ['BANK_BG=1 -> exit 0', 'bg.mjs:114 (no recursion)'], 'dec'),
    N('c1', 20, 130, 170, 50, '1 claude on PATH', ['no-claude, :40'], 'dec'),
    N('c2', 210, 130, 170, 50, '2 NINEROUTER key+url', ['no-key, :41'], 'dec'),
    N('c3', 400, 130, 170, 50, '3 a run is running', ['running, :43'], 'dec'),
    N('c4', 590, 130, 170, 50, '4 infraBreaker', ['2 infra fails, :44'], 'dec'),
    N('c5', 780, 130, 170, 50, '5 daily spend', ['>= $10/24 h, :45'], 'dec'),
    N('c6', 970, 130, 220, 56, '6 ANY ready run? [03]', ['Blocks if >= 1 ready run', 'Replaces READY_CAP=5'], 'dec', ['03']),
    N('c7', 970, 240, 220, 66, '7 pick(project) [01][02]', ['>= 5 files older than 4 h', 'logs & stubs count equally', 'cooldown 6 h on fail'], 'dec', ['01', '02']),
    N('c8', 780, 240, 170, 50, '8 router ping', ['no-router, :51'], 'dec'),
    N('c9', 590, 240, 170, 50, '9 takeLock', ['bg.lock taken last :53'], 'dec'),
    N('pr', 400, 240, 170, 50, 'pruneRuns', ['clean old runs :54'], 'proc'),
    N('sp', 210, 240, 170, 50, 'spawn detached', ['child takes token :130'], 'proc'),
    N('chain', 20, 240, 170, 50, 'runChain()', ['1 run; stops at ready'], 'proc'),
    N('lk', 20, 360, 300, 80, 'bg.lock (lock.mjs)', ['atomic mkdir, stale 2 h', 'released by driver finally'], 'store'),
    N('ready', 360, 360, 380, 80, 'Single Ready Run Invariant [03]', ['Background curate stops whenever ANY ready run waits.', 'Prevents draft stacking, race conditions and run conflicts.', 'Unreviewed runs strictly bound automatic spend.'], 'ok', ['03']),
  ];
  const edges = [
    { a: 't', b: 'isbg' }, { a: 'isbg', b: 'c1', via: [[345, 100], [105, 100]], l: 'no' },
    { a: 'c1', b: 'c2' }, { a: 'c2', b: 'c3' }, { a: 'c3', b: 'c4' }, { a: 'c4', b: 'c5' }, { a: 'c5', b: 'c6' },
    { a: 'c6', b: 'c7' }, { a: 'c7', b: 'c8' }, { a: 'c8', b: 'c9' }, { a: 'c9', b: 'pr', l: 'ok' }, { a: 'pr', b: 'sp' },
    { a: 'sp', b: 'chain', d: true, l: 'child' },
    { a: 'c9', b: 'lk', d: true },
    { a: 'c6', b: 'ready', d: true },
  ];
  const svg = svgOf({ w: 1220, h: 480, nodes, edges, raw: label(20, 110, 'Gate check sequence (ordered: cheapest to lock, atomic at step 9)') });
  page('gate.html', 'Curate Component: Gate & Admission Control', svg, [
    settledPanel(['01', '03']),
    panel('Key Gate Changes', [
      '<b>Check 6: Single Ready Run</b>: background curate stops if <i>any</i> project has a run in <code>ready</code> state waiting for review ([03]). Eliminates draft collision between stacked runs.',
      '<b>Check 7: 4h Own-Age Rule</b>: counts logs and non-noise stubs with <code>mtime &gt; 4 hours</code> ([01][02]). No backlog item inspection, no live transcript checks.',
      '<b>Strict Spend Bound</b>: daily cap ($10 default), infra breaker (2 consecutive fails halt), role budget ($5 cap), and single ready run ceiling guarantee no runaway spend.',
    ]),
    panel('Locking Integrity', [
      'Lock <code>bg.lock</code> taken as step 9 after all checks pass, so a refusal leaves no leftover lock.',
      'Child process inherits token via <code>BANK_BG_LOCK</code>; lock releases in <code>finally</code> block of driver.',
    ]),
  ], 'Admission control guarantees that curate runs only when the environment is sound and previous outcomes are reviewed.');
}

// ============ 3. PREP ============
{
  const nodes = [
    N('cli', 20, 20, 210, 56, 'driver prepStep', ['curate prep --project p', '--stage --one-batch'], 'proc'),
    N('read', 270, 20, 210, 56, 'read work/<p>/log/*.md', ['reads logs & stubs', 'mtime age calculation'], 'proc'),
    N('f1', 270, 110, 210, 60, '1. age filter [01]', ['keep if now - mtime >= 4 h', 'no backlog item lookup!'], 'dec', ['01']),
    N('f2', 270, 200, 210, 56, '2. skip-session filter', ['skip orchestrator session', 'prep.mjs:56-59'], 'dec'),
    N('unit', 530, 20, 220, 70, 'Independent Units [02]', ['Each log = 1 unit', 'Each non-noise stub = 1 unit', 'NO pairUnits! NO liveTr!'], 'ok', ['02']),
    N('noise', 530, 120, 220, 60, 'stubNoise filter', ['empty/single-turn stubs -> noise', 'archived with run without LLM'], 'dec'),
    N('pack', 530, 210, 220, 60, 'batch packing & one-batch', ['oldest batch kept (40k chars)', 'remaining wait in log/'], 'proc'),
    N('frz', 800, 50, 240, 80, 'File Lifecycle in Run [04]', ['Files stay in log/ during curate', '(missed in-flight edits accepted)', 'Or optional gitignored curating/'], 'ok', ['04']),
    N('sc', 800, 160, 240, 60, 'startCommit', ['git rev-parse HEAD in bank', 'base for target-changed check'], 'store', ['03']),
    N('out', 1080, 80, 230, 120, 'run dir written', ['units.json: list of units & noise', 'started timestamp, startCommit', 'batch-k.prompt.md', 'status.json: running', 'NO unitHash in units.json! [04]'], 'store', ['04']),
    N('rmv', 800, 280, 510, 80, 'Eliminated Logic in Prep [01][02][04]', ['- Deleted pairUnits() and orphan pairing tracking', '- Deleted liveTr transcript-liveness hold', '- Deleted isCuratedText hash filter (archive folder handles this)', '- Deleted unitHash snapshot & files hash table in units.json'], 'bad', ['01', '02', '04']),
  ];
  const edges = [
    { a: 'cli', b: 'read' }, { a: 'read', b: 'f1' }, { a: 'f1', b: 'f2' },
    { a: 'f2', b: 'unit', via: [[490, 228], [490, 55]] },
    { a: 'unit', b: 'noise' }, { a: 'noise', b: 'pack' },
    { a: 'pack', b: 'frz', via: [[765, 240], [765, 90]] },
    { a: 'frz', b: 'sc' }, { a: 'frz', b: 'out', via: [[1055, 90], [1055, 120]] },
    { a: 'sc', b: 'out', via: [[1055, 190], [1055, 150]] },
  ];
  const svg = svgOf({ w: 1340, h: 390, nodes, edges, raw: label(20, 110, 'Prep flow: independent unit selection & simplified file lifecycle') });
  page('prep.html', 'Curate Component: Prep & File Isolation', svg, [
    settledPanel(['01', '02', '04']),
    panel('Simplified File Lifecycle ([04])', [
      'Instead of computing body SHA-1 hashes and checking for edits at 3 subsequent stages, files remain in <code>log/</code> during the curate run.',
      'Any edits made to logs during the curate run are accepted as missed (the next session naturally creates new files).',
      'If an implementation uses <code>work/&lt;p&gt;/log/curating/</code>, that directory must be gitignored in <code>$MEMORY_BANK/.gitignore</code> so concurrent <code>bank sync</code> cannot commit in-flight files.',
      'Moving files at commit uses a collision suffix (<code>&lt;slug&gt;-1.md</code>), never overwriting existing files.',
    ]),
    panel('Unit Independence ([02])', [
      'Each log is its own unit; each stub with signals is its own unit. No complex pairing logic.',
      'Stubs without logs (645 of 827 stubs in bank) are handled directly as first-class signal sources.',
      'Duplicate claims across logs and stubs are deduplicated later by the writer and drafter.',
    ]),
  ], 'Prep isolates candidate inputs physically to make concurrent tampering impossible.');
}

// ============ 4. DRIVER ============
{
  const nodes = [
    N('pre', 20, 20, 150, 56, 'preflight', ['1-token ping per model', 'driver.mjs:268'], 'proc'),
    N('p', 195, 20, 160, 56, 'prep [01][02][04]', ['selects units & startCommit', 'files in log/ (or curating/)'], 'proc', ['04']),
    N('e', 380, 20, 160, 56, 'extract', ['haiku low, pool of 4', '1 retry on malformed'], 'ext'),
    N('v', 565, 20, 150, 56, 'validate', ['checks line bounds', 'driver.mjs:131'], 'proc'),
    N('g', 740, 20, 150, 56, 'grep + inputs', ['claims & rules ledger', 'driver.mjs:152'], 'proc'),
    N('w', 915, 20, 160, 56, 'writer (sonnet)', ['facts -> notes', 'out: manifest.json'], 'ext'),
    N('d', 915, 95, 160, 56, 'drafter (sonnet)', ['lessons -> rules/skills', 'out: drafts.json'], 'ext'),
    N('rep', 1100, 55, 170, 60, 'repair (code) [04]', ['JSON trailing cleanup, today()', 'prunes orphans (no merge dups)'], 'proc', ['04']),
    N('ver', 1100, 155, 170, 60, 'verify (per-role) [04]', ['independent verification', 'rejects duplicate draft targets'], 'dec', ['04']),
    N('ret', 915, 185, 160, 60, '1 retry (role) [04]', ['only failing role retried', 'drafter resolves duplicate targets'], 'proc', ['04']),
    N('v2', 1100, 255, 170, 60, 'verify #2 [04]', ['repair + re-verify', 'pass -> ready; fail -> fail'], 'dec', ['04']),
    N('rd', 1300, 155, 150, 60, 'status: ready [03]', ['counts, costUsd', 'driver.mjs:281'], 'ok', ['03']),
    N('fail', 740, 255, 170, 60, 'S.fail() [04]', ['status failed; uncurated', 'files remain in log/ for next run'], 'bad', ['04']),
  ];
  const edges = [
    { a: 'pre', b: 'p' }, { a: 'p', b: 'e' }, { a: 'e', b: 'v' }, { a: 'v', b: 'g' },
    { a: 'g', b: 'w' }, { a: 'g', b: 'd', via: [[900, 48], [900, 123]] },
    { a: 'w', b: 'rep', via: [[1085, 48], [1085, 85]] }, { a: 'd', b: 'rep', via: [[1085, 123], [1085, 85]] },
    { a: 'rep', b: 'ver' },
    { a: 'ver', b: 'rd', l: 'both pass' },
    { a: 'ver', b: 'ret', l: 'role error', via: [[1090, 215]] },
    { a: 'ret', b: 'v2', via: [[1000, 285], [1090, 285]] },
    { a: 'v2', b: 'rd', via: [[1280, 285], [1280, 185]], l: 'pass' },
    { a: 'v2', b: 'fail', l: 'fail' },
  ];
  const svg = svgOf({ w: 1470, h: 350, nodes, edges, raw: label(20, 110, 'Driver pipeline: deterministic execution with single bounded retry') });
  page('driver.html', 'Curate Component: Driver Pipeline & Retry Policy', svg, [
    settledPanel(['03', '04']),
    panel('Clean Retry Architecture ([04])', [
      '<b>Code Repair First</b>: strips trailing garbage after JSON array / code fence, adds default created date (<code>today()</code>), and prunes orphan staged notes. <code>mergeDraftTargets</code> is deleted.',
      '<b>Verify Rejects Duplicate Targets</b>: verify checks writer and drafter independently and rejects duplicate draft targets without regex blame().',
      '<b>Single Bounded Retry</b>: only the role that produced errors is called a second time. The drafter fixes duplicate draft targets cleanly on this retry.',
      '<b>Failure Recovery</b>: if verify #2 fails, the run fails cleanly; uncurated files remain in <code>log/</code> for next run.',
    ]),
    panel('Budget & Timeout Protections', [
      'Each role call has an explicit budget cap ($5 max per call) and timeout (extractor 300s, writer/drafter 600s).',
      'At most 1 retry per role per run bounds maximum run cost strictly.',
    ]),
  ], 'The driver enforces deterministic pipeline progress without cascading or unconstrained LLM retries.');

  // Evidence timeline
  const tl = svgOf({ w: 1500, h: 260, nodes: [], edges: [], raw: timelineSvg(20, 40, 1180) });
  page('evidence-timeline.html', 'Evidence: Analysis of Failed Run 20261113-055127', tl, [
    tablePanel('Historical Cost Breakdown', ['Role / Attempt', 'Cost (USD)', 'Duration', 'Result'], [
      ['extractor#1', '$0.175', '56 s', 'ok'],
      ['extractor#2 (validate retry)', '$0.359', '93 s', 'ok'],
      ['writer#1', '$1.400', '248 s', 'ok'],
      ['drafter#1', '$1.559', '570 s', 'ok (took 95% of timeout)'],
      ['writer#2 (respawn)', '$2.444', '357 s', 'failed: "stale" output'],
      ['drafter#2 (respawn)', 'unlogged ($0)', '600 s', 'killed: timeout 600027 ms'],
      ['Total', '<b>$5.9371</b>', '1366 s', 'Run Failed'],
    ]),
    panel('Why the New Design Eliminates Every Error in this Run', [
      '<b>1. Unit Edit Error</b>: caused by noise stub <code>...stub-lSY4DSWd.md</code> being edited during run. <i>Solved</i>: <code>unitProblems</code> deleted; edits during run are accepted as missed ([04]).',
      '<b>2. Unnecessary Drafter Respawn</b>: drafter was respawned because blame() grouped errors together. <i>Solved</i>: verify checks roles independently ([04]).',
      '<b>3. Stale Output Failure</b>: runner marked writer output stale. <i>Solved</i>: unified retry mechanism removes the brittle mtime &lt; t0 rule.',
    ]),
  ], 'Historical baseline run proving how the old design accumulated costs without reaching review.');
}

console.log('built 1-4');
