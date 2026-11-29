// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { createConnection, RpcError } = require('../../src/opencode/client');

function pipePair() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  const sent = [];
  let buf = '';
  child.stdin.setEncoding('utf8');
  child.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { sent.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
  });
  return { child, sent, say: (s) => child.stdout.write(s) };
}

const flush = () => new Promise((r) => setImmediate(r));

test('requests get their responses, split or joined however the lines arrive', async () => {
  const { child, sent, say } = pipePair();
  const conn = createConnection(child);
  const a = conn.request('initialize', { protocolVersion: 1 });
  const b = conn.request('session/new', { cwd: '/w' });
  await flush();
  assert.deepEqual(sent.map((m) => [m.id, m.method]), [[1, 'initialize'], [2, 'session/new']]);
  say('{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s');
  say('1"}}\n{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}\n');
  assert.deepEqual(await b, { sessionId: 's1' });
  assert.deepEqual(await a, { protocolVersion: 1 });
});

test('an error response rejects with its code; notifications reach the handler', async () => {
  const { child, say } = pipePair();
  const seen = [];
  const conn = createConnection(child, { onNotification: (m, p) => seen.push([m, p]) });
  const r = conn.request('session/set_model', {});
  await flush();
  say('{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s","update":{"sessionUpdate":"agent_message_chunk"}}}\n');
  say('{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"Method not found"}}\n');
  await assert.rejects(r, (e) => e instanceof RpcError && e.code === -32601 && e.method === 'session/set_model');
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], 'session/update');
});

test('a request from the agent is answered with what the handler resolves, however late', async () => {
  const { child, sent, say } = pipePair();
  let release;
  createConnection(child, { onRequest: (method) => new Promise((resolve) => { release = () => resolve({ outcome: { outcome: 'selected', optionId: method } }); }) });
  say('{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{}}\n');
  await flush();
  assert.equal(sent.length, 0, 'no answer until the user decides');
  release();
  await flush();
  await flush();
  assert.deepEqual(sent[0], { jsonrpc: '2.0', id: 7, result: { outcome: { outcome: 'selected', optionId: 'session/request_permission' } } });
});

test('an unhandled agent request gets method-not-found', async () => {
  const { child, sent, say } = pipePair();
  createConnection(child);
  say('{"jsonrpc":"2.0","id":3,"method":"fs/read_text_file","params":{}}\n');
  await flush();
  await flush();
  assert.equal(sent[0].error.code, -32601);
});

test('the process exiting fails what is pending and reports once', async () => {
  const { child } = pipePair();
  const exits = [];
  const conn = createConnection(child, { onExit: (i) => exits.push(i) });
  const r = conn.request('session/prompt', {}, { timeoutMs: 0 });
  child.emit('exit', 1, null);
  child.emit('exit', 1, null);
  await assert.rejects(r, /exited/);
  assert.equal(exits.length, 1);
  assert.equal(conn.closed, true);
  await assert.rejects(conn.request('initialize', {}), /not running/);
});

test('a request times out when asked to', async () => {
  const { child } = pipePair();
  const conn = createConnection(child);
  await assert.rejects(conn.request('session/list', {}, { timeoutMs: 20 }), /timed out/);
});

/* A child whose stdout is fed chunk by chunk, synchronously. */
function chunkedChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stdout.setEncoding = () => {};
  child.stdin = new PassThrough();
  return child;
}

test('notifications come out the same, one per line, wherever the chunks split the stream', () => {
  const lines = ['', ' ', ...Array.from({ length: 40 }, (_, i) => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { n: i, text: `é✓ ${'z'.repeat(i * 37)}` } }))];
  const stream = `${lines.join('\n')}\r\n\n`;
  let seed = 7;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let round = 0; round < 30; round++) {
    const child = chunkedChild();
    const seen = [];
    createConnection(child, { onNotification: (m, p) => seen.push(p.n) });
    for (let i = 0; i < stream.length;) { const n = 1 + rand(round % 3 ? 200 : 5); child.stdout.emit('data', stream.slice(i, i + n)); i += n; }
    assert.deepEqual(seen, Array.from({ length: 40 }, (_, i) => i), `round ${round}`);
  }
});

test('a line of tens of megabytes that arrives in many chunks is read in well under a second', () => {
  const child = chunkedChild();
  let size = 0;
  createConnection(child, { onNotification: (m, p) => { size = p.data.length; } });
  const line = `${JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { data: 'y'.repeat(32 * 1024 * 1024) } })}\n`;
  const t = Date.now();
  for (let i = 0; i < line.length; i += 65536) child.stdout.emit('data', line.slice(i, i + 65536));
  assert.equal(size, 32 * 1024 * 1024);
  assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`);
});
