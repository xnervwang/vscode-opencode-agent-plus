// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Through extension.js with the window tests' fake backend: the source's close action, which Agent Plus's
 * closeConversation() sends, closes the conversation's chat tab here as its close button does. The conversation stays
 * in OpenCode and in the list; a turn it was running stops with its last tab.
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
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'na-ext-close-'));
process.env.OPENCODE_AGENT_PLUS_HOME = HOME;
process.env.OPENCODE_AGENT_PLUS_TEST_BACKEND = path.join(ROOT, 'test', 'vscode', 'fake-backend.js');
process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL = '1';
const extension = require('../../extension');

const core = {
  version: '1.20.0',
  features: [],
  sources: [],
  registerSource(s) { core.sources.push(s); return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; },
};
control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: core } });

/* VS Code's close: the tabs leave their group, then the panels of those that had a page are disposed. */
const panelOf = new Map();
vscode.window.tabGroups.close = async (tabs) => {
  const list = [].concat(tabs);
  control.state.closedTabs.push(...list);
  control.closeTabs(list);
  for (const t of list) { const p = panelOf.get(t); if (p) { panelOf.delete(t); p.dispose(); } }
  return true;
};

const memento = (m) => ({ get: (k, d) => (m.has(k) ? m.get(k) : d), update: async (k, v) => { m.set(k, v); }, keys: () => [...m.keys()] });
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
const fakeDb = () => JSON.parse(fs.readFileSync(path.join(HOME, 'fake-backend.json'), 'utf8'));

test('the close action closes the chat tab of a conversation shown here, even one running a turn, and refuses one not shown here', async () => {
  control.state.config['opencodeAgentPlus.model'] = 'fake/fake-small';
  const api = extension.activate(context);
  await api.test.registered;
  assert.strictEqual(api.test.agentPlus.accepted, true);
  const source = core.sources[0];
  assert.strictEqual(source.sessionActions.close, true, 'the session list offers close');

  const opened = [];
  control.state.handlers['vscode.openWith'] = (uri) => { opened.push(uri); return true; };
  const provider = control.state.editors['opencodeAgentPlus.chat'].provider;
  /* Starts a conversation from the list, and gives it a tab in front with its page. */
  const start = async () => {
    const made = await source.runSessionAction('create', [], { where: 'tab' });
    const id = made.results[0].sessionId;
    const uri = opened[opened.length - 1];
    const panel = control.panel();
    await provider.resolveCustomEditor(provider.openCustomDocument(uri), panel);
    panel.fromPage({ type: 'ready' });
    control.setTabs([control.chatTab(id)]);
    panelOf.set(control.groups[0].tabs[0], panel);
    return { id, panel };
  };
  const close = async (id) => (await source.runSessionAction('close', [id], {})).results;

  const idle = await start();
  await api.test.send(idle.id, 'Reply with only the word alpha.');
  await until(() => { const s = api.test.snapshot(idle.id); return s && s.activity === 'stopped' && s.lastReplyAt; });
  const folder = api.test.snapshot(idle.id).cwd;
  assert.deepStrictEqual(await close(idle.id), [{ sessionId: idle.id, outcome: 'done' }]);
  assert.strictEqual(control.groups[0].tabs.length, 0, 'its tab is gone');
  await until(() => !api.test.snapshot(idle.id));
  assert.strictEqual(api.test.snapshot(idle.id), null, 'this window let go of it');
  assert.ok(fakeDb().sessions[idle.id], 'OpenCode keeps the conversation');
  assert.ok((await source.listSessions({ folders: [folder], cursor: null, limit: 500 })).sessions.some((s) => s.sessionId === idle.id), 'the list still has it');
  assert.deepStrictEqual(await close(idle.id), [{ sessionId: idle.id, outcome: 'refused', reason: 'Not closed: it is not shown in this window.' }]);

  const busy = await start();
  await api.test.send(busy.id, 'Use the shell tool to run the command "sleep 600" in the foreground.');
  assert.ok(await until(() => { const s = api.test.snapshot(busy.id); return s && s.activity === 'working'; }), 'its turn is running');
  assert.deepStrictEqual(await close(busy.id), [{ sessionId: busy.id, outcome: 'done' }],
    'a conversation running a turn is closed too: Agent Plus sends close for it only once the caller has confirmed');
  await until(() => !api.test.snapshot(busy.id));
  assert.strictEqual(api.test.snapshot(busy.id), null);
  assert.deepStrictEqual((await source.runSessionAction('open', [busy.id], { where: 'tab' })).results, [{ sessionId: busy.id, outcome: 'done' }], 'opened again from the list');
  const again = control.panel();
  await provider.resolveCustomEditor(provider.openCustomDocument(opened[opened.length - 1]), again);
  const back = await until(() => api.test.snapshot(busy.id));
  assert.ok(back, 'open here again');
  assert.notStrictEqual(back.activity, 'working', 'the turn stopped with its tab');
  control.setTabs([control.chatTab(busy.id)]);
  panelOf.set(control.groups[0].tabs[0], again);
  assert.deepStrictEqual(await close(busy.id), [{ sessionId: busy.id, outcome: 'done' }]);
  await until(() => !api.test.snapshot(busy.id));

  /* A tab VS Code restored after a reload has no page until it is shown, and closes the same way. */
  control.setTabs([control.fileTab('/w/notes.txt'), control.chatTab(idle.id)]);
  assert.deepStrictEqual(await close(idle.id), [{ sessionId: idle.id, outcome: 'done' }]);
  assert.deepStrictEqual(control.groups[0].tabs.map((t) => t.label), ['notes.txt'], 'the other tab stays');
  extension.deactivate();
});
