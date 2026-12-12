// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* Tests for src/host/supervisor-marks.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSupervisorMarks, supervisorsIn, tablePath } = require('../../src/host/supervisor-marks');
const claudeData = require('../../src/host/claude-data');

const { name: NAME, earlier: EARLIER, mark: MARK } = claudeData.names();

const X = 'ses_0b30fc9f72497c16aaaa';
const Y = 'ses_0b30fc9f72497c16bbbb';
const Z = 'ses_0b30fc9f72497c16cccc';
const CLAUDE = '3f2b6c1e-0000-4000-8000-00000000000a';
const key = (id) => `opencode-plus:${id}`;

test('a conversation is a supervisor only while its entry looks after a conversation or has All or New conversations on', () => {
  const table = { version: 5, stewards: {
    [key(X)]: { manages: [key(Y)], at: 1 },
    [key(Y)]: { manages: [], all: true, at: 2 },
    [key(Z)]: { manages: [], newSince: 1764000000000, at: 3 },
    [key('ses_idle0000000000000000')]: { manages: [], all: false, newSince: 0, at: 4 },
  } };
  assert.deepEqual([...supervisorsIn(table)].sort(), [X, Y, Z]);
});

test('only this extension\'s keys count, and a broken entry is left out', () => {
  const table = { version: 5, stewards: {
    [CLAUDE]: { manages: [key(Y)] },
    'codex:019a2b3c-0000-7000-8000-000000000001': { all: true },
    'opencode-plus:': { all: true },
    [key(X)]: null,
    [key(Y)]: 'all',
    [key(Z)]: { manages: 'not a list', newSince: '1764000000000' },
  } };
  assert.deepEqual([...supervisorsIn(table)], []);
  assert.deepEqual([...supervisorsIn(null)], []);
  assert.deepEqual([...supervisorsIn({ version: 5 })], []);
});

test('a table before version 5 names no supervisor of another agent; version 5 and later do', () => {
  const stewards = { [key(X)]: { manages: [CLAUDE] } };
  assert.deepEqual([...supervisorsIn({ version: 4, stewards })], [], 'version 4 has only Claude Code supervisors');
  assert.deepEqual([...supervisorsIn({ stewards })], [], 'a table without a version names none');
  assert.deepEqual([...supervisorsIn({ version: '5', stewards })], [], 'a table whose version is not a number names none');
  assert.deepEqual([...supervisorsIn({ version: 5, stewards })], [X]);
  assert.deepEqual([...supervisorsIn({ version: 6, stewards })], [X]);
  const claudeOnly = { version: 4, stewards: { [CLAUDE]: { manages: [key(X)] } } };
  assert.deepEqual([...supervisorsIn(claudeOnly)], [], 'a conversation that a Claude Code supervisor looks after is not a supervisor');
});

test('the table is found in CLAUDE_CONFIG_DIR, or under ~/.claude, in the earlier folder while no folder of the new name holds the mark', () => {
  const none = path.join(os.tmpdir(), 'oap-crowns-no-such-config');
  assert.equal(tablePath({ CLAUDE_CONFIG_DIR: none }), path.join(none, 'plugins', 'data', EARLIER, 'stewards.json'));
  assert.equal(path.dirname(path.dirname(tablePath({}))), path.join(os.homedir(), '.claude', 'plugins', 'data'));
});

/* A configuration folder with Claude Code Plus's data folder in one of three states: only the earlier folder; both, the
   new one without the mark; and the new one with the mark. */
function claudeConfig(kind) {
  const config = fs.mkdtempSync(path.join(os.tmpdir(), `oap-crowns-${kind}-`));
  const data = path.join(config, 'plugins', 'data');
  fs.mkdirSync(path.join(data, EARLIER), { recursive: true });
  if (kind !== 'only') fs.mkdirSync(path.join(data, NAME));
  if (kind === 'moved') fs.writeFileSync(path.join(data, NAME, MARK), '{}\n');
  return { config, earlier: path.join(data, EARLIER, 'stewards.json'), now: path.join(data, NAME, 'stewards.json') };
}

test('tablePath() is in the folder of the new name only once it holds the mark', () => {
  const got = ['only', 'both', 'moved'].map((kind) => {
    const c = claudeConfig(kind);
    const at = tablePath({ CLAUDE_CONFIG_DIR: c.config });
    fs.rmSync(c.config, { recursive: true, force: true });
    return at === (kind === 'moved' ? c.now : c.earlier) ? kind : `${kind}: ${at}`;
  });
  assert.deepEqual(got, ['only', 'both', 'moved']);
});

test('check() finds the table\'s folder again each time, so a mark written or the folder moved between two checks is followed', (t) => {
  const c = claudeConfig('only');
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = c.config;
  t.after(() => {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved;
    fs.rmSync(c.config, { recursive: true, force: true });
  });
  /* `title` changes the file's size: two writes in one tick of the file system's clock can leave the same modification
     time. */
  const write = (file, id, title = '') => fs.writeFileSync(file, JSON.stringify({ version: 5, stewards: { [key(id)]: { manages: [key(Z)], title } } }));
  const marks = createSupervisorMarks();
  write(c.earlier, X);
  assert.equal(marks.check(), true);
  assert.deepEqual(marks.list(), [X], 'only the earlier folder: its table');

  fs.mkdirSync(path.dirname(c.now));
  write(c.now, Y);
  assert.equal(marks.check(), false, 'a folder of the new name without the mark is not read');
  assert.deepEqual(marks.list(), [X]);

  fs.writeFileSync(path.join(path.dirname(c.now), MARK), '{}\n');
  assert.equal(marks.check(), true, 'the mark written since the last check: the new folder\'s table');
  assert.deepEqual(marks.list(), [Y]);

  /* The move as Claude Code Plus makes it: the mark into the earlier folder, the folder renamed, and a link of the
     earlier name to the moved folder. */
  fs.rmSync(path.dirname(c.now), { recursive: true });
  assert.equal(marks.check(), true, 'the new folder gone: the earlier one again');
  assert.deepEqual(marks.list(), [X]);
  fs.writeFileSync(path.join(path.dirname(c.earlier), MARK), '{}\n');
  fs.renameSync(path.dirname(c.earlier), path.dirname(c.now));
  fs.symlinkSync(path.dirname(c.now), path.dirname(c.earlier), 'junction');
  assert.equal(marks.check(), false, 'the moved table names the same supervisors');
  assert.deepEqual(marks.list(), [X]);
  write(c.now, Z, 'Moved');
  assert.equal(marks.check(), true, 'a change to the moved table is read');
  assert.deepEqual(marks.list(), [Z]);
  marks.dispose();
});

test('check() reads the table again when it changes, tells its listeners when the supervisors change, and keeps the supervisors when the file does not parse', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-crowns-'));
  const file = path.join(dir, 'stewards.json');
  const lines = [];
  const marks = createSupervisorMarks({ file, log: (l) => lines.push(l) });
  let told = 0;
  const sub = marks.onDidChange(() => told++);
  const write = (t) => fs.writeFileSync(file, typeof t === 'string' ? t : JSON.stringify(t));

  assert.equal(marks.check(), false, 'no file: no supervisor, and nothing changed');
  assert.equal(marks.has(X), false);

  write({ version: 5, stewards: { [key(X)]: { manages: [key(Y)] } } });
  assert.equal(marks.check(), true);
  assert.equal(marks.has(X), true);
  assert.equal(marks.has(Y), false, 'the conversation it looks after is not a supervisor');
  assert.deepEqual(marks.list(), [X]);
  assert.equal(told, 1);
  assert.equal(marks.check(), false, 'the same file is not read again');
  assert.equal(told, 1);

  write('{"version": 5, "stewards": {');
  assert.equal(marks.check(), false, 'check() is false for a file that does not parse');
  assert.equal(marks.has(X), true, 'a file that does not parse leaves the supervisors as they were');
  assert.equal(told, 1);

  write({ version: 5, stewards: { [key(X)]: { manages: [key(Y)] }, [key(Z)]: { manages: [], newSince: 5 } } });
  assert.equal(marks.check(), true, 'the file is read again once it parses');
  assert.deepEqual(marks.list().sort(), [X, Z]);
  assert.equal(told, 2);

  write({ version: 5, stewards: { [key(Z)]: { manages: [], newSince: 5 } } });
  assert.equal(marks.check(), true, 'taken off the table');
  assert.equal(marks.has(X), false);
  assert.equal(told, 3);

  write({ version: 5, stewards: { [key(Z)]: { manages: [], newSince: 5, title: 'Renamed' } } });
  assert.equal(marks.check(), false, 'a change that leaves the same supervisors does not call the listeners');
  assert.equal(told, 3);

  fs.unlinkSync(file);
  assert.equal(marks.check(), true, 'the file removed: no supervisors');
  assert.deepEqual(marks.list(), []);
  assert.equal(told, 4);
  assert.ok(lines.some((l) => l.includes(X)), 'the supervisors found are logged');

  write({ version: 5, stewards: { [key(X)]: { all: true } } });
  sub.dispose();
  assert.equal(marks.check(), true);
  assert.equal(told, 4, 'a disposed listener is not called');
  marks.dispose();
  fs.unlinkSync(file);
  assert.equal(marks.check(), false, 'nothing is read once disposed');
  fs.rmSync(dir, { recursive: true, force: true });
});
