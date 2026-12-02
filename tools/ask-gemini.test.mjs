import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EXIT,
  parseTree,
  findControl,
  extractAnswer,
  detectFailureState,
  isAnswerComplete,
  withGeminiLock,
  askGemini,
} from './ask-gemini.mjs';

const NEW_CHAT_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — New chat", App: Gemini.

0 standard window Gemini — New chat
\t1 split group
\t\t2 button Search
\t\t3 button Toggle Sidebar
\t\t4 button Gemini
\t\t5 button (selected) New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 text Hi Ya, what’s on your mind?
\t\t\t36 scroll area, Value: Ask Gemini, Secondary Actions: scroll up, scroll down
\t\t\t\t37 text entry area (settable) Ask Gemini
\t\t\t38 button Attach
\t\t\t39 button Share screen
\t\t\t40 button 4 Neon, Choose model, Secondary Actions: 4 Neon
\t\t\t41 button Use microphone (⌘D)`;

const TYPED_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — New chat", App: Gemini.

0 standard window Gemini — New chat
\t1 split group
\t\t5 button (selected) New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t36 scroll area, Value: Reply with PONG 42, Secondary Actions: scroll up, scroll down
\t\t\t\t37 text entry area (settable) Ask Gemini
\t\t\t40 button 4 Neon, Choose model, Secondary Actions: 4 Neon
\t\t\t94 button Submit`;

const STREAMING_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — PONG 42", App: Gemini.

0 standard window Gemini — PONG 42
\t1 split group
\t\t5 button New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 heading Reply with PONG 42
\t\t\t36 text PONG
\t\t\t41 scroll area, Value: Ask Gemini, Secondary Actions: scroll up, scroll down
\t\t\t\t42 text entry area (settable) Ask Gemini
\t\t\t45 button 4 Neon, Choose model
\t\t\t46 button Stop`;

const COMPLETED_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — PONG 42", App: Gemini.

0 standard window Gemini — PONG 42
\t1 split group
\t\t5 button New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 heading Reply with PONG 42
\t\t\t36 heading Summary
\t\t\t37 text PONG 42
\t\t\t38 table row
\t\t\t\t39 cell Key
\t\t\t\t40 cell Value
\t\t\t41 button Copy
\t\t\t42 button Good response
\t\t\t43 scroll area, Value: Ask Gemini, Secondary Actions: scroll up, scroll down
\t\t\t\t44 text entry area (settable) Ask Gemini
\t\t\t47 button 4 Neon, Choose model
\t\t\t48 button Use microphone (⌘D)`;

const NOT_SIGNED_IN_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini", App: Gemini.

0 standard window Gemini
\t1 split group
\t\t2 text Welcome to Gemini
\t\t3 button Sign in`;

const QUOTA_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — Research", App: Gemini.

0 standard window Gemini — Research
\t1 split group
\t\t5 button New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 heading Research question
\t\t\t36 text You’ve reached your usage limit for 4 Neon. Try again later or switch models.`;

test('parseTree and findControl locate controls by role and label regardless of index', () => {
  const nodes = parseTree(NEW_CHAT_TREE);
  assert.equal(findControl(nodes, 'newChat')?.index, 5);
  assert.equal(findControl(nodes, 'input')?.index, 37);
  assert.equal(findControl(nodes, 'modelPicker')?.index, 40);
  assert.equal(findControl(nodes, 'submit'), null);

  const typedNodes = parseTree(TYPED_TREE);
  assert.equal(findControl(typedNodes, 'submit')?.index, 94);
});

test('extractAnswer extracts answer text after prompt heading and excludes UI buttons', () => {
  const nodes = parseTree(COMPLETED_TREE);
  const answer = extractAnswer(nodes, 'Reply with PONG 42');
  assert.equal(answer, 'Summary\nPONG 42\nKey\nValue');
});

test('isAnswerComplete stays false while Stop button is present and true once gone with answer', () => {
  assert.equal(isAnswerComplete(parseTree(STREAMING_TREE), 'Reply with PONG 42'), false);
  assert.equal(isAnswerComplete(parseTree(COMPLETED_TREE), 'Reply with PONG 42'), true);
});

test('detectFailureState identifies not-signed-in and quota-limit fixtures', () => {
  assert.equal(detectFailureState(parseTree(NOT_SIGNED_IN_TREE))?.code, EXIT.NOT_SIGNED_IN);
  assert.equal(detectFailureState(parseTree(QUOTA_TREE))?.code, EXIT.QUOTA_EXCEEDED);
  assert.equal(detectFailureState(parseTree(NEW_CHAT_TREE)), null);
});

test('askGemini returns distinct non-zero exit codes and actionable stderr for each failure fixture', async () => {
  const cases = [
    {
      name: 'app not running',
      expectedCode: EXIT.APP_NOT_RUNNING,
      match: /not running/i,
      runner: async (args) => {
        if (args[1] === 'list-apps') return { ok: true, result: { apps: [] } };
        throw new Error(`unexpected: ${args.join(' ')}`);
      },
    },
    {
      name: 'no window',
      expectedCode: EXIT.NO_WINDOW,
      match: /no open window/i,
      runner: async (args) => {
        if (args[1] === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
        if (args[1] === 'list-windows') return { ok: true, result: { windows: [] } };
        throw new Error(`unexpected: ${args.join(' ')}`);
      },
    },
    {
      name: 'not signed in',
      expectedCode: EXIT.NOT_SIGNED_IN,
      match: /not signed in/i,
      runner: async (args) => {
        if (args[1] === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
        if (args[1] === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
        if (args[1] === 'get-app-state') return { ok: true, result: { snapshot: { treeText: NOT_SIGNED_IN_TREE } } };
        throw new Error(`unexpected: ${args.join(' ')}`);
      },
    },
    {
      name: 'quota exceeded',
      expectedCode: EXIT.QUOTA_EXCEEDED,
      match: /account "Ya".*Account and settings/i,
      runner: async (args) => {
        if (args[1] === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
        if (args[1] === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
        if (args[1] === 'get-app-state') return { ok: true, result: { snapshot: { treeText: NEW_CHAT_TREE } } };
        if (args[1] === 'set-value') return { ok: true, result: { snapshot: { treeText: TYPED_TREE } } };
        if (args[1] === 'click') return { ok: true, result: { snapshot: { treeText: QUOTA_TREE } } };
        throw new Error(`unexpected: ${args.join(' ')}`);
      },
    },
    {
      name: 'timeout',
      expectedCode: EXIT.TIMED_OUT,
      match: /timed out/i,
      runner: async (args) => {
        if (args[1] === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
        if (args[1] === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
        if (args[1] === 'get-app-state') return { ok: true, result: { snapshot: { treeText: STREAMING_TREE } } };
        if (args[1] === 'set-value') return { ok: true, result: { snapshot: { treeText: TYPED_TREE } } };
        if (args[1] === 'click') return { ok: true, result: { snapshot: { treeText: STREAMING_TREE } } };
        throw new Error(`unexpected: ${args.join(' ')}`);
      },
      extraOpts: { timeoutMs: 25, pollMs: 5 },
    },
  ];

  const codes = new Set();
  for (const c of cases) {
    const res = await askGemini({
      prompt: 'Reply with PONG 42',
      model: 'neon',
      noLock: true,
      pollMs: 1,
      stablePolls: 1,
      ...c.extraOpts,
      runner: c.runner,
    });
    assert.equal(res.exitCode, c.expectedCode, `${c.name} exit code`);
    assert.match(res.stderr, c.match, `${c.name} stderr`);
    assert.equal(res.stderr.trim().split('\n').length, 1, `${c.name} single stderr line`);
    codes.add(res.exitCode);
  }
  assert.equal(codes.size, cases.length, 'each failure mode has a distinct exit code');
});

test('askGemini happy path switches model if needed, submits prompt, waits for stable answer, and prints stdout', async () => {
  const calls = [];
  let stateCalls = 0;
  const res = await askGemini({
    prompt: 'Reply with PONG 42',
    model: 'hydrogen',
    noLock: true,
    pollMs: 1,
    stablePolls: 2,
    runner: async (args) => {
      calls.push(args);
      const cmd = args[1];
      if (cmd === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
      if (cmd === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
      if (cmd === 'get-app-state') {
        stateCalls++;
        if (stateCalls === 1) return { ok: true, result: { snapshot: { treeText: NEW_CHAT_TREE } } };
        if (stateCalls === 2) return { ok: true, result: { snapshot: { treeText: STREAMING_TREE } } };
        return { ok: true, result: { snapshot: { treeText: COMPLETED_TREE } } };
      }
      if (cmd === 'click' && args.includes('40')) {
        return {
          ok: true,
          result: {
            snapshot: {
              treeText: `${NEW_CHAT_TREE}\n\t\t\t54 popover\n\t\t\t\t56 button Everyday help, 4 Hydrogen\n\t\t\t\t57 button Deeper analysis, 4 Neon`,
            },
          },
        };
      }
      if (cmd === 'click' && args.includes('56')) {
        return {
          ok: true,
          result: {
            snapshot: {
              treeText: NEW_CHAT_TREE.replace('40 button 4 Neon, Choose model', '40 button 4 Hydrogen, Choose model'),
            },
          },
        };
      }
      if (cmd === 'set-value') return { ok: true, result: { snapshot: { treeText: TYPED_TREE } } };
      if (cmd === 'click' && args.includes('94')) return { ok: true, result: { snapshot: { treeText: STREAMING_TREE } } };
      throw new Error(`unexpected: ${args.join(' ')}`);
    },
  });

  assert.equal(res.exitCode, EXIT.OK);
  assert.equal(res.stdout, 'Summary\nPONG 42\nKey\nValue');
  assert.ok(calls.some((a) => a.includes('click') && a.includes('56')), 'clicked Hydrogen option');
  assert.ok(calls.some((a) => a.includes('click') && a.includes('94')), 'clicked Submit');
});

test('askGemini selects model directly when model picker popover is already open', async () => {
  const OPEN_PICKER_TREE = `${NEW_CHAT_TREE.replace('40 button 4 Neon, Choose model, Secondary Actions: 4 Neon', '40 button 4 Hydrogen, Choose model, Secondary Actions: 4 Hydrogen')}\n\t\t\t54 popover\n\t\t\t\t56 button Everyday help, 4 Hydrogen\n\t\t\t\t57 button Deeper analysis, 4 Neon`;
  const calls = [];
  let stateCalls = 0;
  const res = await askGemini({
    prompt: 'Reply with PONG 42',
    model: 'neon',
    noLock: true,
    pollMs: 1,
    stablePolls: 1,
    runner: async (args) => {
      calls.push(args);
      const cmd = args[1];
      if (cmd === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
      if (cmd === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
      if (cmd === 'get-app-state') {
        stateCalls++;
        if (stateCalls === 1) return { ok: true, result: { snapshot: { treeText: OPEN_PICKER_TREE } } };
        return { ok: true, result: { snapshot: { treeText: COMPLETED_TREE } } };
      }
      if (cmd === 'click' && args.includes('40')) {
        return {
          ok: true,
          result: {
            snapshot: {
              treeText: NEW_CHAT_TREE.replace('40 button 4 Neon, Choose model', '40 button 4 Hydrogen, Choose model'),
            },
          },
        };
      }
      if (cmd === 'click' && args.includes('57')) {
        return { ok: true, result: { snapshot: { treeText: NEW_CHAT_TREE } } };
      }
      if (cmd === 'set-value') return { ok: true, result: { snapshot: { treeText: TYPED_TREE } } };
      if (cmd === 'click' && args.includes('94')) return { ok: true, result: { snapshot: { treeText: COMPLETED_TREE } } };
      throw new Error(`unexpected: ${args.join(' ')}`);
    },
  });

  assert.equal(res.exitCode, EXIT.OK);
  assert.equal(res.stdout, 'Summary\nPONG 42\nKey\nValue');
  assert.ok(!calls.some((a) => a.includes('click') && a.includes('40')), 'did not toggle already-open model picker closed');
  assert.ok(calls.some((a) => a.includes('click') && a.includes('57')), 'clicked Neon option directly');
});

test('askGemini fails with MODEL_UNAVAILABLE without clicking when open picker option is disabled', async () => {
  const OPEN_DISABLED_TREE = `${NEW_CHAT_TREE.replace('40 button 4 Neon, Choose model, Secondary Actions: 4 Neon', '40 button 4 Hydrogen, Choose model, Secondary Actions: 4 Hydrogen')}\n\t\t\t54 popover\n\t\t\t\t56 button Everyday help, 4 Hydrogen\n\t\t\t\t57 button (disabled) Deeper analysis, 4 Neon`;
  const calls = [];
  const res = await askGemini({
    prompt: 'Reply with PONG 42',
    model: 'neon',
    noLock: true,
    pollMs: 1,
    stablePolls: 1,
    runner: async (args) => {
      calls.push(args);
      const cmd = args[1];
      if (cmd === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
      if (cmd === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
      if (cmd === 'get-app-state') return { ok: true, result: { snapshot: { treeText: OPEN_DISABLED_TREE } } };
      throw new Error(`unexpected: ${args.join(' ')}`);
    },
  });

  assert.equal(res.exitCode, EXIT.MODEL_UNAVAILABLE);
  assert.match(res.stderr, /unavailable or locked/i);
  assert.ok(!calls.some((a) => a.includes('click')), 'did not click disabled option or toggle picker');
});

test('withGeminiLock serializes concurrent calls and fails fast with LOCK_BUSY when held past waitMs', async () => {
  const lockDir = mkdtempSync(join(tmpdir(), 'ask-gemini-lock-test-'));
  try {
    let releaseFirst;
    const firstDone = new Promise((r) => { releaseFirst = r; });
    let firstStarted;
    const firstStartedP = new Promise((r) => { firstStarted = r; });

    const p1 = withGeminiLock({ lockDir, waitMs: 500, pollMs: 10, staleMs: 60000 }, async () => {
      firstStarted();
      await firstDone;
      return 'first';
    });

    await firstStartedP;

    await assert.rejects(
      () => withGeminiLock({ lockDir, waitMs: 30, pollMs: 5, staleMs: 60000 }, async () => 'second'),
      (err) => err?.exitCode === EXIT.LOCK_BUSY && /another ask-gemini session/i.test(err.message),
    );

    releaseFirst();
    assert.equal(await p1, 'first');

    const third = await withGeminiLock({ lockDir, waitMs: 200, pollMs: 5, staleMs: 60000 }, async () => 'third');
    assert.equal(third, 'third');
  } finally {
    rmSync(lockDir, { recursive: true, force: true });
  }
});

const TABLE_ROW_COMPLETED_TREE = `App=com.google.GeminiMacOS (pid 3141)
Window: "Gemini — Evaluating RAG Systems", App: Gemini.

0 standard window Gemini — Evaluating RAG Systems
\t80 split group
\t\t84 button New chat
\t\t152 menu button Account and settings
\t\t185 scroll area, Value: Ask Gemini, Secondary Actions: scroll up, scroll down
\t\t\t186 text entry area (settable) Ask Gemini
\t\t189 button Neon, Choose model, Secondary Actions: Neon
\t\t222 button Use microphone (⌘D)
\t\t191 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t192 table row
\t\t\t\t193 cell
\t\t\t\t\t223 heading Explain the main approaches to evaluating retrieval augmented generation systems, including practical metrics, limitations, and a worked example. Provide a detailed answer., Secondary Actions: show menu
\t\t\t210 table row
\t\t\t\t211 cell To take this further into implementation:
\t\t\t\t\t224 container Evaluating a RAG system requires separating **retrieval quality** from **generation quality**. ## Practical Metrics | Metric | Meaning | |---|---| | **Context Recall** | Ground truth coverage. |
\t\t\t\t\t\t225 text entry area Evaluating a RAG system requires separating retrieval quality from generation quality.
\t\t\t\t\t\t227 text entry area ￼
\t\t\t\t\t\t228 text entry area Metric Meaning Context Recall Ground truth coverage.
\t\t\t\t\t\t229 button Copy table
\t\t\t\t\t\t239 text To take this further into implementation:
\t\t\t\t\t\t240 button Write a runnable Python evaluation script
\t\t\t\t\t243 button Good response
\t\t\t\t\t244 button Bad response
\t\t\t\t\t245 button Regenerate
\t\t\t\t\t246 button Copy response
\t\t\t\t\t247 button More actions
\t\t\t248 table row
\t\t\t\t249 cell Your privacy & Gemini
\t\t\t\t\t250 container Gemini is AI and can make mistakes, including about people. Your privacy & Gemini
\t\t\t\t\t\t251 link [Your privacy & Gemini](https://support.google.com/gemini?p=privacy_help)`;

test('extractAnswer and isAnswerComplete handle table-row prompt/response layout and container markdown', () => {
  const prompt = 'Explain the main approaches to evaluating retrieval augmented generation systems, including practical metrics, limitations, and a worked example. Provide a detailed answer.';
  const nodes = parseTree(TABLE_ROW_COMPLETED_TREE);
  assert.equal(isAnswerComplete(nodes, prompt), true);
  assert.equal(
    extractAnswer(nodes, prompt),
    'Evaluating a RAG system requires separating **retrieval quality** from **generation quality**. ## Practical Metrics | Metric | Meaning | |---|---| | **Context Recall** | Ground truth coverage. |',
  );
});

test('askGemini ignores quota-like text in stale chat before opening New chat', async () => {
  const STALE_QUOTA_CHAT_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — Old chat", App: Gemini.

0 standard window Gemini — Old chat
\t1 split group
\t\t5 button New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 heading Old prompt
\t\t\t36 text You’ve reached your usage limit for 4 Neon. Try again later or switch models.
\t\t\t43 scroll area, Value: Ask Gemini, Secondary Actions: scroll up, scroll down
\t\t\t\t44 text entry area (settable) Ask Gemini`;

  const res = await askGemini({
    prompt: 'Reply with PONG 42',
    model: 'neon',
    noLock: true,
    pollMs: 1,
    stablePolls: 1,
    runner: async (args) => {
      const cmd = args[1];
      if (cmd === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
      if (cmd === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
      if (cmd === 'get-app-state') return { ok: true, result: { snapshot: { treeText: STALE_QUOTA_CHAT_TREE } } };
      if (cmd === 'click' && args.includes('5')) return { ok: true, result: { snapshot: { treeText: NEW_CHAT_TREE } } };
      if (cmd === 'set-value') return { ok: true, result: { snapshot: { treeText: TYPED_TREE } } };
      if (cmd === 'click' && args.includes('94')) return { ok: true, result: { snapshot: { treeText: COMPLETED_TREE } } };
      throw new Error(`unexpected: ${args.join(' ')}`);
    },
  });

  assert.equal(res.exitCode, EXIT.OK);
  assert.equal(res.stdout, 'Summary\nPONG 42\nKey\nValue');
});

test('askGemini does not false-positive QUOTA_EXCEEDED on prompts or normal answers mentioning rate limits', async () => {
  const prompt = 'Explain HTTP 429 too many requests and quota exceeded handling';
  const STREAMING_RATE_LIMIT_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — Rate Limits", App: Gemini.

0 standard window Gemini — Rate Limits
\t1 split group
\t\t5 button New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 heading ${prompt}
\t\t\t36 text HTTP 429 Too Many Requests means the client hit an API usage limit or quota exceeded threshold.
\t\t\t45 button 4 Neon, Choose model
\t\t\t46 button Stop`;

  const COMPLETED_RATE_LIMIT_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — Rate Limits", App: Gemini.

0 standard window Gemini — Rate Limits
\t1 split group
\t\t5 button New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 heading ${prompt}
\t\t\t36 text HTTP 429 Too Many Requests means the client hit an API usage limit or quota exceeded threshold.
\t\t\t41 button Copy response
\t\t\t42 button Good response
\t\t\t43 scroll area, Value: Ask Gemini, Secondary Actions: scroll up, scroll down
\t\t\t\t44 text entry area (settable) Ask Gemini`;

  let stateCalls = 0;
  const res = await askGemini({
    prompt,
    model: 'neon',
    noLock: true,
    pollMs: 1,
    stablePolls: 1,
    runner: async (args) => {
      const cmd = args[1];
      if (cmd === 'list-apps') return { ok: true, result: { apps: [{ bundleId: 'com.google.GeminiMacOS' }] } };
      if (cmd === 'list-windows') return { ok: true, result: { windows: [{ id: 91768 }] } };
      if (cmd === 'get-app-state') {
        stateCalls++;
        if (stateCalls === 1) return { ok: true, result: { snapshot: { treeText: NEW_CHAT_TREE } } };
        return { ok: true, result: { snapshot: { treeText: COMPLETED_RATE_LIMIT_TREE } } };
      }
      if (cmd === 'set-value') return { ok: true, result: { snapshot: { treeText: TYPED_TREE } } };
      if (cmd === 'click' && args.includes('94')) return { ok: true, result: { snapshot: { treeText: STREAMING_RATE_LIMIT_TREE } } };
      throw new Error(`unexpected: ${args.join(' ')}`);
    },
  });

  assert.equal(res.exitCode, EXIT.OK);
  assert.equal(
    res.stdout,
    'HTTP 429 Too Many Requests means the client hit an API usage limit or quota exceeded threshold.',
  );
});

test('extractAnswer does not collide short prompt with answer subheadings starting with the prompt', () => {
  const SHORT_PROMPT_COLLISION_TREE = `App=com.google.GeminiMacOS (pid 91093)
Window: "Gemini — Summary", App: Gemini.

0 standard window Gemini — Summary
\t1 split group
\t\t5 button New chat
\t\t32 menu button Account and settings
\t\t34 scroll area, Secondary Actions: scroll up, scroll down
\t\t\t35 heading Summary
\t\t\t36 text Intro paragraph
\t\t\t37 heading Summary of key points
\t\t\t38 text Bullet details
\t\t\t41 button Good response`;

  const nodes = parseTree(SHORT_PROMPT_COLLISION_TREE);
  assert.equal(
    extractAnswer(nodes, 'Summary'),
    'Intro paragraph\nSummary of key points\nBullet details',
  );
});
