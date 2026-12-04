// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Loaded as a development extension by test/vscode/peer-harness.js, the module through which Agent Plus's three-agent
 * window test drives this extension. That runner starts the window with no OPENCODE_* variables in its environment, so
 * this reads the ones the module wants from env.json in the folder its setting names, and puts them in the extension
 * host's environment as it activates, which is at once: this extension activates once startup has finished, and reads
 * them then. The folder is then served as ../helper serves the one OPENCODE_AGENT_PLUS_UI_CONTROL names.
 */
const fs = require('fs');
const path = require('path');

function activate(context) {
  const vscode = require('vscode');
  const dir = vscode.workspace.getConfiguration('opencodeAgentPlusPeerTest').get('control');
  if (typeof dir !== 'string' || !dir || !path.isAbsolute(dir)) return;
  let env = {};
  try { env = JSON.parse(fs.readFileSync(path.join(dir, 'env.json'), 'utf8')); } catch (_) { env = {}; }
  for (const [k, v] of Object.entries(env && typeof env === 'object' ? env : {})) {
    if (/^OPENCODE_AGENT_PLUS_/.test(k) && typeof v === 'string') process.env[k] = v;
  }
  process.env.OPENCODE_AGENT_PLUS_UI_CONTROL = dir;
  require(path.join(__dirname, '..', 'helper', 'extension.js')).activate(context);
}

module.exports = { activate, deactivate() {} };
