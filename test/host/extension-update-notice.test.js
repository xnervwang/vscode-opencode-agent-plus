// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The extension watching the list of installed extensions for a later version of itself (src/host/update-notice.js),
 * in a stand-in editor: nothing in Restricted Mode, the list read once the workspace is trusted, and each later
 * version written into it afterwards said once, with a Reload Window button. The editor replaces the file as it
 * installs, so it is replaced here too.
 *
 * The extension is installed in this repository, which the work plan copies its plugin from, so the window runs a
 * profile other than the default one: that profile keeps its own extensions.json beside its global storage.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./fake-vscode');

const ROOT = path.join(__dirname, '..', '..');
const BACKEND = path.join(ROOT, 'test', 'vscode', 'fake-backend.js');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const ID = `${PKG.publisher}.${PKG.name}`;
const HERE = PKG.version;
const { vscode, control } = fake.create();
fake.install(vscode);
vscode.workspace.isTrusted = false;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-update-'));
const HOME = path.join(TMP, 'home');
fs.mkdirSync(HOME);
process.env.OPENCODE_AGENT_PLUS_HOME = HOME;
process.env.OPENCODE_AGENT_PLUS_TEST_BACKEND = BACKEND;
process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL = '1';
const extension = require('../../extension');

const PROFILE = path.join(TMP, 'User', 'profiles', 'p1');
const LIST = path.join(PROFILE, 'extensions.json');
const STORAGE = path.join(PROFILE, 'globalStorage', ID);
fs.mkdirSync(STORAGE, { recursive: true });
/* As the editor writes it: a new file renamed over the old one. */
const put = (v) => {
  fs.writeFileSync(`${LIST}.vsctmp`, JSON.stringify([{ identifier: { id: ID }, version: v, relativeLocation: `${ID}-${v}` },
    { identifier: { id: 'xnervwang.agent-plus' }, version: '1.17.3', relativeLocation: 'xnervwang.agent-plus-1.17.3' }]));
  fs.renameSync(`${LIST}.vsctmp`, LIST);
};
const bump = (n) => HERE.split('.').map((x, i, a) => (i === a.length - 1 ? String(Number(x) + n) : x)).join('.');
const said = (v) => `OpenCode Agent Plus ${v} is installed. Reload the window once to start it; until then this window runs ${HERE}.`;
const told = () => control.state.said.filter((s) => / is installed\. Reload the window once to start it; /.test(s.message)).map((s) => [s.message, ...s.buttons]);
const reloads = () => control.state.commands.filter((c) => c[0] === 'workbench.action.reloadWindow').length;
const refused = () => control.state.log.join('\n').match(/extensions\.json: (EMFILE|ENOSPC)\b/);
const settle = (ms) => new Promise((r) => setTimeout(r, ms));
const memento = (m) => ({ get: (k, d) => (m.has(k) ? m.get(k) : d), update: async (k, v) => { m.set(k, v); }, keys: () => [...m.keys()] });

control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: { version: '1.17.3',
  registerSource: () => ({ accepted: true, code: '', reason: '', registration: { dispose() {} } }) } } });
const context = {
  subscriptions: [],
  secrets: control.secrets,
  extensionPath: ROOT,
  extensionUri: vscode.Uri.file(ROOT),
  globalStorageUri: vscode.Uri.file(STORAGE),
  globalState: memento(new Map()),
  workspaceState: memento(new Map()),
  extension: { packageJSON: { version: HERE } },
};

test('in Restricted Mode the list is not watched; once trusted, a later version installed while this one runs is said once with Reload Window, and each one after it', async (t) => {
  put(HERE);
  extension.activate(context);
  put(bump(1));
  await settle(700);
  const untrusted = told().length;

  control.state.answers.push(['is installed. Reload the window once to start it', 'Reload Window']);
  control.grantTrust();
  await settle(100);
  const trusted = [told(), reloads()];

  put(bump(2));
  await settle(1500);
  const later = told().map((m) => m[0]);
  put(HERE);
  await settle(1500);
  const same = told().length;

  for (const d of context.subscriptions.splice(0)) { try { d.dispose(); } catch (_) { /* gone */ } }
  extension.deactivate();
  put(bump(3));
  await settle(1500);
  const disposed = told().length;
  fs.rmSync(TMP, { recursive: true, force: true });

  assert.deepStrictEqual([untrusted, trusted], [0, [[[said(bump(1)), 'Reload Window']], 1]],
    'nothing is said before the workspace is trusted; trusting it reads the list, says which later version is installed, and its button reloads the window');
  if (refused()) { t.skip(`this machine refused to watch another file (${refused()[1]})`); return; }
  assert.deepStrictEqual([later, same, disposed], [[said(bump(1)), said(bump(2))], 2, 2],
    'the list stays watched: a later version written after start is said once, the running version written again says nothing, and nothing is said once the window closes');
});
