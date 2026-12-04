// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Runs the extension with a supervisors' table that makes one of its conversations a supervisor. Its tab shows the
 * crown after the title and Agent Plus lists it with `steward: true`; both follow the table when Agent Plus reports a
 * change of supervisors, and at the session list's poll when nothing reports it. tab-marks.test.js checks the crown's
 * place before the envelope.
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
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-ext-crown-'));
const CLAUDE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-ext-crown-claude-'));
process.env.OPENCODE_AGENT_PLUS_HOME = HOME;
process.env.CLAUDE_CONFIG_DIR = CLAUDE_HOME;
process.env.OPENCODE_AGENT_PLUS_TEST_BACKEND = path.join(ROOT, 'test', 'vscode', 'fake-backend.js');
process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL = '1';
const extension = require('../../extension');

const CROWN = '\u{1F451}';
const CLAUDE_ID = '3f2b6c1e-0000-4000-8000-00000000000a';
const TABLE = path.join(CLAUDE_HOME, 'plugins', 'data', 'agent-work-plan-claude-code-extras', 'stewards.json');
const memento = (m) => ({ get: (k, d) => (m.has(k) ? m.get(k) : d), update: async (k, v) => { m.set(k, v); }, keys: () => [...m.keys()] });

/* A fake Agent Plus with the supervisor members. No source here names a supervisor of these conversations; tell() fires
   onDidChangeStewards as Claude Code Plus does after it changes the table. */
const listeners = new Set();
const core = {
  version: '1.16.0',
  features: ['stewards', 'stewardList', 'stewardLead'],
  sources: [],
  registerSource(s) { core.sources.push(s); return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; },
  stewardOf: () => null,
  stewardsOf: () => [],
  onDidChangeStewards(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
  tell() { for (const fn of [...listeners]) fn(); },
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
const writeTable = (body) => {
  fs.mkdirSync(path.dirname(TABLE), { recursive: true });
  const tmp = `${TABLE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(body));
  fs.renameSync(tmp, TABLE);
};

test('a supervisor\'s tab and its rows in Agent Plus have the crown only while the table names it', async () => {
  const api = extension.activate(context);
  await api.test.registered;
  assert.strictEqual(api.test.agentPlus.accepted, true);
  const source = core.sources[0];
  let changes = 0;
  source.onDidChangeConversations(() => changes++);
  let sessionChanges = 0;
  source.onDidChangeSessions(() => sessionChanges++);

  const opened = [];
  control.state.handlers['vscode.openWith'] = (uri) => { opened.push(uri); return true; };
  const made = await source.runSessionAction('create', [], { where: 'tab' });
  const id = made.results[0].sessionId;
  const provider = control.state.editors['opencodeAgentPlus.chat'].provider;
  const panel = control.panel();
  await provider.resolveCustomEditor(provider.openCustomDocument(opened[0]), panel);
  assert.strictEqual(panel.title, 'New conversation', 'no table yet: no crown');
  const mine = async () => (await source.listConversations()).find((c) => c.sessionId === id);
  assert.ok(!('steward' in await mine()));
  const cwd = (await mine()).cwd;

  // Claude Code Plus makes it a supervisor: it looks after a Claude Code conversation.
  writeTable({ version: 5, stewards: { [`opencode-plus:${id}`]: { manages: [CLAUDE_ID], at: Date.now(), title: 'Lead' } }, leads: {}, tickets: {} });
  const before = changes, sessionsBefore = sessionChanges;
  core.tell();
  assert.strictEqual(panel.title, `New conversation ${CROWN}`, 'the crown after the title once Agent Plus reports the change');
  assert.deepStrictEqual(api.test.supervisors(), [id]);
  assert.strictEqual((await mine()).steward, true, 'listed with steward true');
  assert.strictEqual((await mine()).title, 'New conversation');
  assert.ok(changes > before, 'Agent Plus is told to read the list again');
  assert.ok(sessionChanges > sessionsBefore, 'the session list is told to read its rows again');
  const rows = (await source.listSessions({ folders: [cwd] })).sessions;
  assert.strictEqual(rows.find((r) => r.sessionId === id).steward, true, 'its session list row has steward true');

  const named = 'New conversation';

  // Taken off the table: nothing ticked and both switches off.
  writeTable({ version: 5, stewards: { [`opencode-plus:${id}`]: { manages: [], at: Date.now() } }, leads: {}, tickets: {} });
  core.tell();
  assert.strictEqual(panel.title, named, 'no crown once the table no longer names it');
  assert.ok(!('steward' in await mine()));
  assert.deepStrictEqual(api.test.supervisors(), []);

  // A change Agent Plus does not report is caught at the session list's next poll.
  writeTable({ version: 5, stewards: { [`opencode-plus:${id}`]: { manages: [], newSince: Date.now(), at: Date.now() } }, leads: {}, tickets: {} });
  assert.ok(await until(() => panel.title === `${named} ${CROWN}`, 8000), `New conversations on, found by the poll: ${panel.title}`);

  // A table of version 4 cannot name it.
  writeTable({ version: 4, stewards: { [`opencode-plus:${id}`]: { manages: [CLAUDE_ID], at: Date.now() } }, leads: {} });
  core.tell();
  assert.strictEqual(panel.title, named, 'version 4: no crown');

  panel.dispose();
  extension.deactivate();
});
