// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');

/* A vscode stand-in that records every call the extension could make to show something or to register anything. */
function fakeVscode() {
  const calls = [];
  const record = (name) => (...args) => { calls.push([name, ...args]); return { dispose() {} }; };
  const channel = { lines: [], info(l) { this.lines.push(l); }, dispose() { calls.push(['channel.dispose']); } };
  const vscode = {
    window: {
      createOutputChannel: (name, opts) => { calls.push(['createOutputChannel', name, opts]); return channel; },
      showInformationMessage: record('showInformationMessage'), showWarningMessage: record('showWarningMessage'),
      showErrorMessage: record('showErrorMessage'), createStatusBarItem: record('createStatusBarItem'),
      registerCustomEditorProvider: record('registerCustomEditorProvider'), registerWebviewViewProvider: record('registerWebviewViewProvider'),
      createTreeView: record('createTreeView'), registerUriHandler: record('registerUriHandler'), withProgress: record('withProgress'),
    },
    commands: { registerCommand: record('registerCommand'), executeCommand: record('executeCommand') },
    workspace: { getConfiguration: record('getConfiguration'), onDidChangeConfiguration: record('onDidChangeConfiguration') },
    languages: new Proxy({}, { get: (_, k) => record(`languages.${String(k)}`) }),
  };
  return { vscode, calls, channel };
}

function memento(calls, name) {
  return { get: (k, d) => d, update: (...a) => { calls.push([`${name}.update`, ...a]); return Promise.resolve(); }, keys: () => [] };
}

test('activation removes the copy, says so in the output channel only, and registers, shows and stores nothing', () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oap-shell-ext-')));
  const root = path.join(home, '.opencode-agent-plus');
  fs.mkdirSync(path.join(root, 'opencode-plugin', 'agent-work-plan', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(root, 'opencode-plugin', 'agent-work-plan', 'index.js'), '');
  fs.mkdirSync(path.join(root, 'plans'), { recursive: true });
  fs.writeFileSync(path.join(root, 'plans', 'ses_0123456789ab.json'), '{}');
  const was = process.env.OPENCODE_AGENT_PLUS_HOME;
  process.env.OPENCODE_AGENT_PLUS_HOME = root;
  const { vscode, calls, channel } = fakeVscode();
  const orig = Module._load;
  Module._load = function (request, ...rest) { return request === 'vscode' ? vscode : orig.call(this, request, ...rest); };
  try {
    delete require.cache[require.resolve('../extension')];
    const ext = require('../extension');
    const subscriptions = [];
    const context = { subscriptions, extension: { packageJSON: require('../package.json') }, globalState: memento(calls, 'globalState'),
      workspaceState: memento(calls, 'workspaceState') };
    const api = ext.activate(context);
    assert.strictEqual(api, undefined, 'no API for other extensions');
    assert.strictEqual(fs.existsSync(path.join(root, 'opencode-plugin')), false);
    assert.strictEqual(fs.readFileSync(path.join(root, 'plans', 'ses_0123456789ab.json'), 'utf8'), '{}');
    assert.deepStrictEqual(calls, [['createOutputChannel', 'OpenCode Agent Plus', { log: true }]], 'nothing but the output channel');
    assert.match(channel.lines[0], /^OpenCode Agent Plus \d+\.\d+\.\d+ is part of Agent Tower now/);
    assert.match(channel.lines[1], /^removed /);
    assert.strictEqual(subscriptions.length, 2);
    for (const s of subscriptions) s.dispose();
    ext.deactivate();
  } finally {
    Module._load = orig;
    if (was === undefined) delete process.env.OPENCODE_AGENT_PLUS_HOME; else process.env.OPENCODE_AGENT_PLUS_HOME = was;
  }
});
