// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * For the tests: Claude Code Plus's data folder under Claude Code's configuration folder `config`, made the folder in
 * use by the rule of opencode-plugin/agent-work-plan/hooks/claude_data.py, whose names src/host/claude-data.js reads:
 * the folder of the new name, with the mark in it. Returns the folder.
 */
const fs = require('fs');
const path = require('path');
const claudeData = require('../src/host/claude-data');

function claudeFolder(config) {
  const { name, mark } = claudeData.names();
  const dir = path.join(config, 'plugins', 'data', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, mark), '{}\n');
  return dir;
}

module.exports = { claudeFolder };
