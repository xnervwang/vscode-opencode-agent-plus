// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* Tests for src/host/claude-data.js: the two folder names and the mark's file name it reads from the plugin's
   claude_data.py, and the folder in use in each state of Claude Code Plus's data folder. */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const claudeData = require('../../src/host/claude-data');
const { PYTHONS } = require('../../src/shared/python-runtime');

const python = PYTHONS.find(([cmd, ...pre]) => cp.spawnSync(cmd, [...pre, '-c', 'import sys; assert sys.version_info >= (3, 7)'], { windowsHide: true }).status === 0) || null;

test('the names are the ones claude_data.py defines', { skip: !python && 'no Python 3.7 or later here' }, () => {
  const [cmd, ...pre] = python;
  const r = cp.spawnSync(cmd, [...pre, '-B', '-c', 'import json, sys\nsys.path.insert(0, sys.argv[1])\nimport claude_data as c\nprint(json.dumps([c.NAME, c.EARLIER_NAME, c.MARK]))',
    path.dirname(claudeData.RULE)], { encoding: 'utf8', windowsHide: true });
  const n = claudeData.names();
  assert.deepEqual(JSON.parse(r.stdout), [n.name, n.earlier, n.mark]);
  assert.notEqual(n.name, n.earlier);
});

test('namesIn() takes only quoted names on lines of their own, and returns null when a name is missing', () => {
  assert.deepEqual(claudeData.namesIn('NAME = "a"\r\nEARLIER_NAME = "b"\r\nNAMES = (NAME, EARLIER_NAME)\r\nMARK = "m.json"\r\n'),
    { name: 'a', earlier: 'b', mark: 'm.json' });
  assert.equal(claudeData.namesIn('NAME = "a"\nMARK = "m.json"\n'), null);
  assert.equal(claudeData.namesIn('NAME = "a/b"\nEARLIER_NAME = "b"\nMARK = "m.json"\n'), null, 'a name is one folder');
  assert.equal(claudeData.namesIn(''), null);
});

test('the earlier folder is in use until the new folder has the mark', (t) => {
  const { name, earlier, mark } = claudeData.names();
  const config = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-claude-data-'));
  t.after(() => fs.rmSync(config, { recursive: true, force: true }));
  const data = path.join(config, 'plugins', 'data');
  const old = path.join(data, earlier), now = path.join(data, name);
  const env = { CLAUDE_CONFIG_DIR: config };
  assert.equal(claudeData.folder(env), old, 'neither folder there yet: the earlier one');
  fs.mkdirSync(old, { recursive: true });
  assert.equal(claudeData.folder(env), old, 'only the earlier folder');
  fs.mkdirSync(now);
  assert.equal(claudeData.folder(env), old, 'both, and no mark in the new one');
  fs.mkdirSync(path.join(now, mark));
  assert.equal(claudeData.folder(env), old, 'a folder named like the mark does not count');
  fs.rmdirSync(path.join(now, mark));
  fs.writeFileSync(path.join(now, mark), '{}\n');
  assert.equal(claudeData.folder(env), now, 'the mark written since the last call: the new one');
  assert.equal(claudeData.folderIn(data), now);

  /* Claude Code Plus moves the folder this way: it writes the mark into the earlier folder, renames that folder and
     leaves a link of the earlier name to it. */
  fs.rmSync(now, { recursive: true });
  assert.equal(claudeData.folder(env), old, 'the new folder gone: the earlier one again');
  fs.writeFileSync(path.join(old, mark), '{}\n');
  assert.equal(claudeData.folder(env), old, 'the mark in the earlier folder alone moves nothing');
  fs.renameSync(old, now);
  fs.symlinkSync(now, old, 'junction');
  assert.equal(claudeData.folder(env), now, 'renamed, with a link left at the earlier name: the new one');
});

test('folder() is under CLAUDE_CONFIG_DIR, else under ~/.claude', () => {
  assert.equal(claudeData.configDir({ CLAUDE_CONFIG_DIR: '/c' }), '/c');
  assert.equal(claudeData.configDir({}), path.join(os.homedir(), '.claude'));
  assert.equal(path.dirname(claudeData.folder({})), path.join(os.homedir(), '.claude', 'plugins', 'data'));
});
