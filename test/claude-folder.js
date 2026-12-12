// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * For the tests: sets up Claude Code Plus's data folder in the configuration folder `config` as moved: under the new
 * name, with the mark in it, so that the rule of opencode-plugin/agent-work-plan/hooks/claude_data.py takes it for the
 * folder in use. The names come from src/host/claude-data.js, which reads them from that file.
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
