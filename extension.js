// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * OpenCode Agent Plus is now part of Agent Tower, which VS Code installs with this release (extensionDependencies).
 * This release has no commands, views or editors. At each start it removes what earlier releases left outside the
 * extension's own folder (src/cleanup.js) and says what it did in its output channel, and nothing else: it shows no
 * message, and it leaves the user's data and settings to Agent Tower, which copies them over and offers to uninstall
 * this extension. Its settings stay declared in package.json so that Agent Tower can read the values set for them,
 * those of a remote machine too.
 */
const vscode = require('vscode');
const cleanup = require('./src/cleanup');

const NAME = 'OpenCode Agent Plus';

function activate(context) {
  const channel = vscode.window.createOutputChannel(NAME, { log: true });
  context.subscriptions.push(channel);
  const log = (line) => channel.info(String(line));
  let version = '';
  try { version = String(context.extension.packageJSON.version || ''); } catch (_) { version = ''; }
  log(`${NAME}${version ? ` ${version}` : ''} is part of Agent Tower now; this release only removes what earlier releases left outside its folder`);
  context.subscriptions.push(cleanup.start({ log }));
}

function deactivate() {}

module.exports = { activate, deactivate };
