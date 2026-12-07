// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Runs the extension with an Agent Plus that offers plan summaries, whose waiting rows name what they wait for. The
 * chat page is sent those, and a click there on a row runs agentPlus.showWorkPlanOf with `row`; a click on a
 * conversation runs agentPlus.openConversation.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./fake-vscode');

const ROOT = path.join(__dirname, '..', '..');
const { vscode, control } = fake.create();
fake.install(vscode);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-ext-awaits-'));
process.env.OPENCODE_AGENT_PLUS_HOME = HOME;
process.env.CLAUDE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-ext-awaits-claude-'));
process.env.OPENCODE_AGENT_PLUS_TEST_BACKEND = path.join(ROOT, 'test', 'vscode', 'fake-backend.js');
process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL = '1';
const extension = require('../../extension');

const CLAUDE_ID = '3f2b6c1e-0000-4000-8000-00000000000b';
const memento = (m) => ({ get: (k, d) => (m.has(k) ? m.get(k) : d), update: async (k, v) => { m.set(k, v); }, keys: () => [...m.keys()] });
const summaryFor = () => ({
  total: 3, done: 0, counts: { doing: 1, waiting: 2 }, current: { number: '1', title: 'Build', state: 'doing', dim: false }, allDone: false, questions: 0,
  open: [
    { number: '1', title: 'Build', state: 'doing', depth: 1 },
    { number: '2', title: 'Ship', state: 'waiting', depth: 1, awaits: { kind: 'row', number: '1', title: 'Build', state: '' } },
    { number: '3', title: 'Merge', state: 'waiting', depth: 1,
      awaits: { kind: 'session', sourceId: 'claude-code', sessionId: CLAUDE_ID, title: 'Keeps a brief', doing: 'Reviewing' } },
  ],
});

const listeners = new Set();
const core = {
  version: '1.21.0',
  features: ['planSummary'],
  sources: [],
  registerSource(s) { core.sources.push(s); return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; },
  planSummary: (sourceId, sessionId) => (sourceId === 'opencode-plus' && sessionId ? summaryFor() : null),
  onDidChangePlanSummary(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
};
control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: core } });

const context = {
  subscriptions: [],
  secrets: control.secrets,
  extensionPath: ROOT,
  extensionUri: vscode.Uri.file(ROOT),
  globalStorageUri: vscode.Uri.file(path.join(HOME, 'storage')),
  globalState: memento(new Map()),
  workspaceState: memento(new Map()),
  extension: { packageJSON: { version: '0.0.1' } },
};
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
};

test('the page is sent what each waiting row waits for, and clicking it runs Agent Plus\'s command', async () => {
  const api = extension.activate(context);
  await api.test.registered;
  assert.strictEqual(api.test.agentPlus.accepted, true);
  const source = core.sources[0];
  const opened = [];
  control.state.handlers['vscode.openWith'] = (uri) => { opened.push(uri); return true; };
  const made = await source.runSessionAction('create', [], { where: 'tab' });
  const id = made.results[0].sessionId;
  const provider = control.state.editors['opencodeAgentPlus.chat'].provider;
  const panel = control.panel();
  await provider.resolveCustomEditor(provider.openCustomDocument(opened[0]), panel);
  panel.fromPage({ type: 'ready', tz: 'UTC' });
  const bar = await until(() => panel.webview.posted.filter((m) => m.type === 'planBar' && m.summary).at(-1));
  assert.ok(bar, 'the page is sent the summary');
  assert.deepStrictEqual(bar.summary.open.map((r) => r.awaits || null), summaryFor().open.map((r) => r.awaits || null),
    'each waiting row keeps the awaits Agent Plus gave');

  const ran = () => control.state.commands.filter(([c]) => c === 'agentPlus.showWorkPlanOf' || c === 'agentPlus.openConversation');
  panel.fromPage({ type: 'planBarOpen', part: 'plan', row: '1' });
  panel.fromPage({ type: 'planBarConversation', sourceId: 'claude-code', sessionId: CLAUDE_ID, title: 'Keeps a brief' });
  panel.fromPage({ type: 'planBarOpen', part: 'plan' });
  panel.fromPage({ type: 'planBarConversation', sourceId: '../x', sessionId: CLAUDE_ID, title: 'Keeps a brief' });
  assert.ok(await until(() => ran().length >= 3), `three commands ran: ${JSON.stringify(ran())}`);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepStrictEqual(ran(), [
    ['agentPlus.showWorkPlanOf', { sourceId: 'opencode-plus', sessionId: id, row: '1' }],
    ['agentPlus.openConversation', { sourceId: 'claude-code', sessionId: CLAUDE_ID, title: 'Keeps a brief' }],
    ['agentPlus.showWorkPlanOf', { sourceId: 'opencode-plus', sessionId: id }],
  ], 'three commands, in order; the conversation with a malformed source id runs none');

  panel.dispose();
  extension.deactivate();
});
