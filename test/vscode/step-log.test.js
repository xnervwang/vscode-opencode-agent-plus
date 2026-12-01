// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* lib/step-log.js, which fills look.json's `log`: the extension's log files, the notices it gave, and the notifications
   on screen since the picture before. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stepLog, logFiles, added } = require('./lib/step-log');

const ID = 'xnervwang.opencode-agent-plus';

test('the notices given since the last read, also once the oldest have dropped out of the list', () => {
  assert.deepEqual(added([], ['a', 'b']), ['a', 'b']);
  assert.deepEqual(added(['a', 'b'], ['a', 'b', 'c']), ['c']);
  assert.deepEqual(added(['a', 'b', 'c'], ['b', 'c', 'd', 'e']), ['d', 'e']);
  assert.deepEqual(added(['a', 'b'], ['a', 'b']), []);
});

test("each picture gets the extension's log lines written since the one before, its new notices and the notifications on screen", async () => {
  const logs = fs.mkdtempSync(path.join(os.tmpdir(), 'step-log-test-'));
  try {
    const dir = path.join(logs, '20260101T000000', 'window1', 'exthost', ID);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.join(logs, '20260101T000000', 'window1', 'exthost', 'other.extension'), { recursive: true });
    fs.writeFileSync(path.join(logs, '20260101T000000', 'window1', 'exthost', 'other.extension', 'Other.log'), 'not ours\n');
    const file = path.join(dir, 'OpenCode Agent Plus.log');
    fs.writeFileSync(file, 'one\ntwo\n');
    assert.deepEqual(logFiles(logs, ID), [file]);
    let told = ['Saved.'];
    let toasts = ['Saved.'];
    const call = async () => told;
    const page = { evaluate: async () => toasts };
    const next = stepLog({ page, call, logs, id: ID });
    assert.deepEqual(await next(), ['one', 'two', 'notice from the extension: Saved.', 'notification on screen: Saved.']);
    fs.appendFileSync(file, 'three\n');
    told = ['Saved.', 'A folder cannot be added.'];
    toasts = [];
    assert.deepEqual(await next(), ['three', 'notice from the extension: A folder cannot be added.']);
    assert.deepEqual(await next(), []);
  } finally {
    fs.rmSync(logs, { recursive: true, force: true });
  }
});
