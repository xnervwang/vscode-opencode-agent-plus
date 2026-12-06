// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* src/host/unsent.js: the messages a conversation had not sent when its window closed, kept for the next window. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createUnsent, KEEP_MS } = require('../../src/host/unsent');

const A = 'ses_unsentstore0000000000a';
const B = 'ses_unsentstore0000000000b';

test('saved messages are taken once, in order, each with its images and files', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'na-unsent-')), 'unsent-messages');
  const u = createUnsent({ store: () => dir, now: () => 1000 });
  assert.equal(u.has(A), false);
  u.save(A, [{ text: 'one', extra: { files: [{ path: '/w/a.txt' }] } }, { text: 'two', running: true }, { nope: 1 }]);
  assert.equal(u.has(A), true);
  assert.deepEqual(u.take(A), [{ text: 'one', extra: { files: [{ path: '/w/a.txt' }] } }, { text: 'two', extra: {} }]);
  assert.deepEqual(u.take(A), [], 'a second window gets nothing');
  assert.equal(u.has(A), false);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('nothing is written for an empty list or a bad id, and an old or unreadable record gives nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-unsent-'));
  let clock = 1000;
  const lines = [];
  const u = createUnsent({ store: () => dir, now: () => clock, log: (l) => lines.push(l) });
  u.save(A, []);
  u.save('../x', [{ text: 'y' }]);
  assert.deepEqual(fs.readdirSync(dir), []);
  u.save(A, [{ text: 'late' }]);
  clock += KEEP_MS;
  assert.equal(u.has(A), false, 'too old to be sent');
  assert.deepEqual(u.take(A), []);
  assert.match(lines.join('\n'), /not sending 1 message\(s\)/);
  fs.writeFileSync(path.join(dir, `${A}.json`), '{');
  assert.equal(u.has(A), false);
  assert.deepEqual(u.take(A), []);
});

test('prune removes the records too old to be sent and keeps the others; forget removes one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-unsent-'));
  let clock = 1000;
  const u = createUnsent({ store: () => dir, now: () => clock });
  u.save(A, [{ text: 'old' }]);
  clock += KEEP_MS;
  u.save(B, [{ text: 'new' }]);
  fs.writeFileSync(path.join(dir, 'not-a-record.txt'), 'x');
  u.prune();
  assert.deepEqual(fs.readdirSync(dir).sort(), ['not-a-record.txt', `${B}.json`]);
  u.forget(B);
  assert.deepEqual(fs.readdirSync(dir), ['not-a-record.txt']);
  createUnsent({ store: () => path.join(dir, 'missing') }).prune();
});
