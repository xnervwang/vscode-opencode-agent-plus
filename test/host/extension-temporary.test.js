// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The extension with an Agent Plus that keeps temporary conversations: it lists the feature, starts one from the create
 * action, puts the hourglass before its tab title while Agent Plus has it as temporary, keeps the mark out of the title it
 * stores, and deletes it with only its own files once nothing has it open.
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
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'na-ext-temp-'));
process.env.OPENCODE_AGENT_PLUS_HOME = HOME;
process.env.OPENCODE_AGENT_PLUS_TEST_BACKEND = path.join(ROOT, 'test', 'vscode', 'fake-backend.js');
process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL = '1';
const extension = require('../../extension');

const SOURCE = 'opencode-plus';
const HOURGLASS = '⏳';
const memento = (m) => ({ get: (k, d) => (m.has(k) ? m.get(k) : d), update: async (k, v) => { m.set(k, v); }, keys: () => [...m.keys()] });

/* Agent Plus with the members of its feature 'temporary'; `ids` is what it has as temporary for this source. */
const listeners = new Set();
const core = {
  version: '1.13.0',
  features: ['temporary'],
  ids: new Set(),
  added: [],
  sources: [],
  registerSource(s) { core.sources.push(s); return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; },
  isTemporary: (sourceId, id) => sourceId === SOURCE && core.ids.has(id),
  temporaryIds: (sourceId) => Object.freeze(sourceId === SOURCE ? [...core.ids].sort() : []),
  onDidChangeTemporary(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
  async addTemporary(sourceId, id, opts) { core.added.push([sourceId, id, opts]); core.ids.add(id); core.tell(); return { ok: true, reason: '' }; },
  tell() { for (const fn of [...listeners]) fn({ sourceId: SOURCE }); },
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
const fakeDb = () => JSON.parse(fs.readFileSync(path.join(HOME, 'fake-backend.json'), 'utf8'));

test('a temporary conversation: started from the create action, marked on its tab while temporary, deleted with only its own files', async () => {
  const api = extension.activate(context);
  await api.test.registered;
  assert.strictEqual(api.test.agentPlus.accepted, true);
  const source = core.sources[0];
  await until(() => source.features.includes('temporary'));
  assert.ok(source.features.includes('temporary'), 'the source lists the feature its Agent Plus has');

  const opened = [];
  control.state.handlers['vscode.openWith'] = (uri) => { opened.push(uri); return true; };
  const made = await source.runSessionAction('create', [], { where: 'tab', temporary: true });
  assert.strictEqual(made.results.length, 1);
  const id = made.results[0].sessionId;
  assert.match(id, /^ses_[0-9a-f]+$/, 'answered with the id, which Agent Plus registers');
  assert.strictEqual(made.results[0].outcome, 'done');
  assert.strictEqual(opened.length, 1, 'opened in a tab');

  const provider = control.state.editors['opencodeAgentPlus.chat'].provider;
  const panel = control.panel();
  await provider.resolveCustomEditor(provider.openCustomDocument(opened[0]), panel);
  assert.strictEqual(panel.title, `${HOURGLASS} New conversation`, 'marked from its first title, before Agent Plus has registered it');
  core.ids.add(id);
  core.tell();
  assert.strictEqual(panel.title, `${HOURGLASS} New conversation`);
  assert.deepStrictEqual(api.test.temporary(id), { supported: true, marked: true, registered: true });

  core.ids.delete(id);
  core.tell();
  assert.strictEqual(panel.title, 'New conversation', 'Keep takes the hourglass off');
  core.ids.add(id);
  core.tell();
  assert.strictEqual(panel.title, `${HOURGLASS} New conversation`);

  /* The rename box shows the title without the mark, and the title stored loses one typed in. */
  control.state.inputAnswer = `${HOURGLASS} Temp notes`;
  assert.strictEqual(await control.state.handlers['opencodeAgentPlus.renameConversation'](id), true);
  assert.ok(!String(control.state.inputs[control.state.inputs.length - 1].value).includes(HOURGLASS), 'the rename box has no hourglass');
  assert.strictEqual(fakeDb().sessions[id].title, 'Temp notes', 'OpenCode stores the title without it');
  await until(() => panel.title === `${HOURGLASS} Temp notes`);
  assert.strictEqual(panel.title, `${HOURGLASS} Temp notes`, 'the tab draws it before the new title');
  const listedRename = await source.runSessionAction('rename', [id], { title: `${HOURGLASS} From the list` });
  assert.deepStrictEqual(listedRename.results, [{ sessionId: id, outcome: 'done' }]);
  assert.strictEqual(fakeDb().sessions[id].title, 'From the list', 'a rename from the session list is stored without it too');

  const del = async () => (await source.runSessionAction('delete', [id], { temporary: true })).results[0];
  let r = await del();
  assert.strictEqual(r.outcome, 'refused');
  assert.match(r.reason, /open in this window/);
  assert.ok(fakeDb().sessions[id], 'nothing is deleted while it is open');

  panel.dispose();
  await until(() => !api.test.snapshot(id));
  control.setTabs([control.chatTab(id)]);
  r = await del();
  assert.strictEqual(r.outcome, 'refused');
  assert.match(r.reason, /has a tab in this window/, 'a tab restored without its page counts as open');
  control.setTabs([], -1);

  core.ids.delete(id);
  r = await del();
  assert.strictEqual(r.outcome, 'refused');
  assert.match(r.reason, /not a temporary conversation/);
  core.ids.add(id);

  /* Its subagent's session, and the files this extension keeps for each of them and for another conversation. */
  const kid = 'ses_childofthetemporary01';
  const other = 'ses_notthetemporary000001';
  const db = fakeDb();
  db.sessions[kid] = { id: kid, title: 'Subagent', cwd: db.sessions[id].cwd, parent: id, lastActiveAt: Date.now(), lastUserAt: 0, lastReplyAt: 0, model: db.sessions[id].model, events: [] };
  db.sessions[other] = { ...db.sessions[kid], id: other, title: 'Other', parent: undefined };
  fs.writeFileSync(path.join(HOME, 'fake-backend.json'), JSON.stringify(db));
  const plans = path.join(HOME, 'plans'), scratch = path.join(HOME, 'scratch'), locks = path.join(HOME, 'locks');
  for (const d of [path.join(plans, 'closed'), path.join(plans, 'stewards-told'), locks]) fs.mkdirSync(d, { recursive: true });
  const own = (s) => [`${s}.json`, `${s}.turn`, `${s}.reply.json`, `${s}.steward.json`, `${s}.handoff-0123456789abcdef.json`,
    path.join('closed', `${s}.json`), path.join('stewards-told', `${s}.json`)];
  for (const s of [id, kid, other]) {
    for (const n of own(s)) fs.writeFileSync(path.join(plans, n), '{}');
    fs.mkdirSync(path.join(scratch, s), { recursive: true });
    fs.writeFileSync(path.join(scratch, s, 'chart.png'), 'png');
  }
  fs.writeFileSync(path.join(locks, `${id}.lock`), JSON.stringify({ pid: 2 ** 22 + 7, host: os.hostname(), at: 1 }));
  const folderFile = path.join(db.sessions[id].cwd || HOME, 'kept-by-the-delete.txt');
  fs.writeFileSync(folderFile, 'the conversation\'s folder is not touched');

  r = await del();
  assert.deepStrictEqual(r, { sessionId: id, outcome: 'done' });
  assert.ok(!fakeDb().sessions[id], 'OpenCode no longer has the conversation');
  for (const s of [id, kid]) {
    for (const n of own(s)) assert.ok(!fs.existsSync(path.join(plans, n)), `${n} is deleted`);
    assert.ok(!fs.existsSync(path.join(scratch, s)), `the scratch folder of ${s} is deleted`);
  }
  assert.ok(!fs.existsSync(path.join(locks, `${id}.lock`)), 'the lock left behind is deleted');
  for (const n of own(other)) assert.ok(fs.existsSync(path.join(plans, n)), `another conversation's ${n} stays`);
  assert.ok(fs.existsSync(path.join(scratch, other, 'chart.png')));
  assert.ok(fs.existsSync(folderFile), 'files in the conversation\'s folder stay');
  assert.ok(fakeDb().sessions[other], 'OpenCode keeps the other conversation');
  assert.ok(control.state.log.some((l) => l.includes(`deleted temporary conversation ${id}`)), 'the log says what went');
  assert.deepStrictEqual(core.added, [], 'Agent Plus registered it from the answer; the window did not register it again');
});
