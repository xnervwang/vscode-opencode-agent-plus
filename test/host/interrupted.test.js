// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createInterrupted, KEEP_MS } = require('../../src/host/interrupted');

const A = '3f2b6c1e-0000-4000-8000-00000000000a';

function setup({ now } = {}) {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'na-int-'));
  const clock = { t: now || 5000 };
  const it = createInterrupted({ store: () => store, now: () => clock.t });
  return { it, store, clock };
}

test('save then take returns the record once and removes the file', () => {
  const { it, store } = setup({ now: 5000 });
  it.save(A);
  assert.ok(fs.existsSync(path.join(store, `${A}.json`)), 'the record is written');
  assert.deepStrictEqual(it.take(A), { at: 5000 });
  assert.ok(!fs.existsSync(path.join(store, `${A}.json`)), 'take removes the file');
  assert.strictEqual(it.take(A), null, 'a second take finds nothing');
});

test('take ignores a record older than keepMs and removes it', () => {
  const { it, store, clock } = setup({ now: 1000 });
  it.save(A);
  clock.t = 1000 + KEEP_MS + 1;
  assert.strictEqual(it.take(A), null);
  assert.ok(!fs.existsSync(path.join(store, `${A}.json`)), 'the stale file is removed');
});

test('take keeps a record exactly keepMs old', () => {
  const { it, clock } = setup({ now: 1000 });
  it.save(A);
  clock.t = 1000 + KEEP_MS;
  assert.deepStrictEqual(it.take(A), { at: 1000 });
});

test('take of a conversation with no record returns null', () => {
  const { it } = setup();
  assert.strictEqual(it.take(A), null);
});

test('a bad id writes nothing and takes nothing', () => {
  const { it, store } = setup();
  it.save('../escape');
  it.save('');
  assert.deepStrictEqual(fs.readdirSync(store), []);
  assert.strictEqual(it.take('../escape'), null);
});

test('take of a corrupt record returns null and removes the file', () => {
  const { it, store } = setup();
  fs.writeFileSync(path.join(store, `${A}.json`), 'not json');
  assert.strictEqual(it.take(A), null);
  assert.ok(!fs.existsSync(path.join(store, `${A}.json`)), 'the corrupt file is removed');
});

test('take of the wrong format returns null', () => {
  const { it, store } = setup({ now: 5000 });
  fs.writeFileSync(path.join(store, `${A}.json`), JSON.stringify({ format: 99, at: 5000 }));
  assert.strictEqual(it.take(A), null);
});

test('forget removes a record without reading it', () => {
  const { it, store } = setup();
  it.save(A);
  it.forget(A);
  assert.ok(!fs.existsSync(path.join(store, `${A}.json`)));
  it.forget(A);
  it.forget('../escape');
});
