// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { createLocks } = require('../../src/host/locks');
const { createSessionManager, subscribe, validId } = require('../../src/host/session-manager');

const A = '3f2b6c1e-0000-4000-8000-00000000000a';
const B = '3f2b6c1e-0000-4000-8000-00000000000b';

/* A conversation with on(fn), driven by the test through fire(event). */
function fakeConversation() {
  const listeners = new Set();
  return {
    sent: [], aborted: 0, disposed: 0,
    on(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
    fire(ev) { for (const fn of [...listeners]) fn(ev); },
    send(text) { this.sent.push(text); return Promise.resolve(); },
    abort() { this.aborted++; },
    dispose() { this.disposed++; },
  };
}

function setup({ infos = {}, looking = false, alive = () => true, pid = 1000, withLocks = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-sm-'));
  const locks = createLocks({ dir, pid, alive });
  const made = [];
  const interrupted = [];
  const unsent = [];
  const manager = createSessionManager({
    locks: withLocks ? locks : undefined,
    info: async (id, conv) => { conv.askedFor = id; return id in infos ? infos[id] : { id, cwd: '/work/folder', status: 'idle' }; },
    makeConversation: async ({ id }) => { const c = fakeConversation(); c.id = id; made.push(c); return c; },
    isLooking: () => looking,
    keepInterrupted: (id) => interrupted.push(id),
    keepUnsent: (id, items) => unsent.push([id, items]),
    now: () => 5000,
  });
  const changes = [];
  manager.onDidChange((e) => changes.push(e.sessionId));
  return { manager, locks, made, changes, interrupted, unsent, dir };
}

test("opens a conversation with the backend's folder and state", async () => {
  const { manager, made, changes } = setup();
  const r = await manager.open(A);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(made.length, 1);
  assert.strictEqual(manager.snapshot(A).cwd, '/work/folder');
  assert.strictEqual(made[0].askedFor, A, 'the info is read with the conversation at hand');
  assert.deepStrictEqual(manager.list(), [{ sessionId: A, title: 'New conversation', named: false, cwd: '/work/folder', activity: 'stopped', unseen: false,
    lastActiveAt: 5000, running: true, lastUserAt: 0, lastReplyAt: 0, background: [], detached: 0 }]);
  assert.deepStrictEqual(changes, [A]);
});

test('a saved conversation keeps its folder, title, times and state', async () => {
  const { manager } = setup({ infos: { [A]: { id: A, cwd: '/other', title: 'Fix the build', lastUserAt: 10, lastReplyAt: 20, lastActiveAt: 30, status: 'waiting', waitingFor: { tool: 'bash' } },
    [B]: { id: B, cwd: '/w', status: 'working', createdAt: '2026-11-24T00:00:00.000Z' } } });
  await manager.open(A);
  const s = manager.snapshot(A);
  assert.strictEqual(s.cwd, '/other');
  assert.strictEqual(s.title, 'Fix the build');
  assert.strictEqual(s.lastUserAt, 10);
  assert.strictEqual(s.lastReplyAt, 20);
  assert.strictEqual(s.lastActiveAt, 30);
  assert.strictEqual(s.activity, 'waiting');
  assert.deepStrictEqual(s.waitingFor, { kind: 'permission', tool: 'bash' });
  await manager.open(B);
  assert.strictEqual(manager.snapshot(B).activity, 'working');
  assert.strictEqual(manager.snapshot(B).lastActiveAt, Date.parse('2026-11-24T00:00:00.000Z'), 'date strings are read too');
});

test('a session the backend does not know is not opened', async () => {
  const { manager, locks, made } = setup({ infos: { [A]: null } });
  const r = await manager.open(A);
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /no such conversation/);
  assert.deepStrictEqual(locks.held(), []);
  assert.strictEqual(made[0].disposed, 1, 'the half-opened conversation is let go');
});

test("without an info function the conversation's own fields are read", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-sm-'));
  const manager = createSessionManager({ locks: createLocks({ dir, pid: 1000 }),
    makeConversation: async ({ id }) => Object.assign(fakeConversation(), { id, cwd: '/proj', title: 'From OpenCode', status: 'waiting', waitingTool: 'bash', lastUserAt: 7, lastReplyAt: 8 }) });
  await manager.open(A);
  const s = manager.snapshot(A);
  assert.deepStrictEqual([s.cwd, s.title, s.activity, s.waitingFor.tool, s.lastUserAt, s.lastReplyAt], ['/proj', 'From OpenCode', 'waiting', 'bash', 7, 8]);
});

test('update() brings titles and newer times from a backend list, for open conversations only', async () => {
  const { manager, changes } = setup();
  await manager.open(A);
  changes.length = 0;
  manager.update([{ id: A, title: 'From the server', lastReplyAt: 9000 }, { id: B, title: 'not open' }, null]);
  assert.strictEqual(manager.snapshot(A).title, 'From the server');
  assert.strictEqual(manager.snapshot(A).lastReplyAt, 9000);
  manager.update([{ id: A, title: '', lastReplyAt: 10 }]);
  assert.strictEqual(manager.snapshot(A).title, 'From the server');
  assert.strictEqual(manager.snapshot(A).lastReplyAt, 9000, 'an older time does not win');
  assert.deepStrictEqual(changes, [A]);
  assert.strictEqual(manager.snapshot(B), null);
});

test('without locks a conversation opens all the same', async () => {
  const { manager } = setup({ withLocks: false });
  assert.strictEqual((await manager.open(A)).ok, true);
  manager.disposeAll();
  assert.deepStrictEqual(manager.ids(), []);
});

test('a turn sets the activity to working, a permission request to waiting with its tool, and a reply nobody has looked at is unseen', async () => {
  const { manager, made } = setup();
  await manager.open(A);
  const c = made[0];
  c.fire({ type: 'userMessage', text: 'List the files\nplease', at: 100 });
  c.fire({ type: 'turnStart', turnId: 't1', at: 101 });
  assert.strictEqual(manager.snapshot(A).activity, 'working');
  assert.strictEqual(manager.snapshot(A).lastUserAt, 100);
  assert.strictEqual(manager.snapshot(A).title, 'List the files', 'the first line of the first message stands in for a title');
  c.fire({ type: 'permission', requestId: 'p1', request: { kind: 'command', tool: 'bash', summary: 'ls' } });
  assert.strictEqual(manager.snapshot(A).activity, 'waiting');
  assert.deepStrictEqual(manager.snapshot(A).waitingFor, { kind: 'permission', tool: 'bash' });
  c.fire({ type: 'permissionSettled', requestId: 'p1', decision: 'allowOnce' });
  assert.strictEqual(manager.snapshot(A).activity, 'working');
  assert.strictEqual(manager.snapshot(A).waitingFor, undefined);
  c.fire({ type: 'text', delta: 'Here' });
  c.fire({ type: 'title', title: 'Listing files' });
  c.fire({ type: 'turnEnd', turnId: 't1', reason: 'endTurn', at: 200 });
  const s = manager.snapshot(A);
  assert.strictEqual(s.activity, 'stopped');
  assert.strictEqual(s.lastReplyAt, 200);
  assert.strictEqual(s.unseen, true);
  assert.strictEqual(s.title, 'Listing files');
  manager.seen(A);
  assert.strictEqual(manager.snapshot(A).unseen, false);
});

test('the snapshot names the model the next message goes to from the first moment, and a model picked in the tab changes it without moving lastActiveAt', async () => {
  const { manager, made, changes } = setup({ infos: { [A]: { id: A, cwd: '/w', status: 'idle', lastActiveAt: 1234 } } });
  await manager.open(A);
  const c = made[0];
  assert.strictEqual('model' in manager.snapshot(A), false, 'a conversation object that names no model gives none');
  c.modelName = 'amazon-bedrock/x.grok';
  assert.strictEqual(manager.snapshot(A).model, 'amazon-bedrock/x.grok', 'read from the conversation each time, before any message');
  changes.length = 0;
  c.modelName = 'amazon-bedrock/moonshot.kimi';
  c.fire({ type: 'ui.model', model: { id: 'amazon-bedrock/moonshot.kimi' } });
  assert.deepStrictEqual(changes, [A], 'picking a model fires a change of the snapshot');
  assert.strictEqual(manager.snapshot(A).model, 'amazon-bedrock/moonshot.kimi');
  assert.strictEqual(manager.snapshot(A).lastActiveAt, 1234);
  Object.defineProperty(c, 'modelName', { get() { throw new Error('gone'); }, configurable: true });
  assert.strictEqual('model' in manager.snapshot(A), false, 'one that throws gives none');
});

test('every turn counts as the user\'s, including one OpenCode begins on its own when background work ends', async () => {
  const { manager, made } = setup();
  await manager.open(A);
  const c = made[0];
  c.fire({ type: 'turnStart', turnId: 't1', at: 10, unsolicited: true });
  c.fire({ type: 'turnEnd', turnId: 't1', reason: 'endTurn', at: 20 });
  assert.strictEqual('lastTurnByUser' in manager.snapshot(A), false, 'the snapshot of a turn that started when a subagent or a background shell ended has no lastTurnByUser');
  assert.strictEqual(manager.snapshot(A).unseen, true, 'and its reply counts as unread');
  c.fire({ type: 'turnStart', turnId: 't2', at: 30, unsolicited: true });
  c.fire({ type: 'userMessage', text: 'Work plan reminder', synthetic: true, at: 31 });
  c.fire({ type: 'turnEnd', turnId: 't2', reason: 'endTurn', at: 40 });
  assert.strictEqual('lastTurnByUser' in manager.snapshot(A), false, 'nor does one in which only a plugin added text');
});

test("a synthetic user message (text a plugin added) sets neither the time of the user's last message nor the title", async () => {
  const { manager, made } = setup();
  await manager.open(A);
  made[0].fire({ type: 'userMessage', text: 'Work plan reminder', synthetic: true, at: 77 });
  assert.strictEqual(manager.snapshot(A).lastUserAt, 0);
  assert.strictEqual(manager.snapshot(A).title, 'New conversation');
});

test("a supervisor's message takes its title from the line after the one naming the supervisor", async () => {
  const { manager, made } = setup();
  await manager.open(A);
  made[0].fire({ type: 'userMessage', text: 'Sent by the supervisor "Build lead" (3f2b6c1e-0000-4000-8000-0000000000cc) for the user:\nCheck the nightly build\nthen report', at: 50 });
  assert.strictEqual(manager.snapshot(A).title, 'Check the nightly build');
  assert.strictEqual(manager.snapshot(A).lastUserAt, 50, "it still counts as the user's message");
});

test('two permission requests: waiting until both are settled', async () => {
  const { manager, made } = setup();
  await manager.open(A);
  const c = made[0];
  c.fire({ type: 'turnStart', turnId: 't', at: 1 });
  c.fire({ type: 'permission', requestId: 'p1', request: { tool: 'edit_file' } });
  c.fire({ type: 'permission', requestId: 'p2', request: { tool: 'bash' } });
  c.fire({ type: 'permissionSettled', requestId: 'p2', decision: 'deny' });
  assert.deepStrictEqual(manager.snapshot(A).waitingFor, { kind: 'permission', tool: 'edit_file' });
  c.fire({ type: 'permissionSettled', requestId: 'p1', decision: 'deny' });
  assert.strictEqual(manager.snapshot(A).activity, 'working');
});

test('a reply the user is looking at and an aborted turn do not mark the conversation unseen', async () => {
  const looking = setup({ looking: true });
  await looking.manager.open(A);
  looking.made[0].fire({ type: 'turnEnd', reason: 'endTurn', at: 9 });
  assert.strictEqual(looking.manager.snapshot(A).unseen, false);

  const away = setup();
  await away.manager.open(A);
  away.made[0].fire({ type: 'turnEnd', reason: 'aborted', at: 9 });
  assert.strictEqual(away.manager.snapshot(A).unseen, false);
  assert.strictEqual(away.manager.snapshot(A).lastReplyAt, 0);
});

test('a conversation another live window runs is not opened here', async () => {
  const { dir } = setup();
  const elsewhere = createLocks({ dir, pid: 4242, alive: () => true });
  elsewhere.acquire(A);
  const manager = createSessionManager({ locks: createLocks({ dir, pid: 1000, alive: () => true }),
    makeConversation: () => { throw new Error('must not be made'); } });
  assert.deepStrictEqual(await manager.open(A), { ok: false, pid: 4242, error: '' });
  assert.strictEqual(manager.has(A), false);
});

test('opening twice at once makes one conversation', async () => {
  const { manager, made } = setup();
  const [r1, r2] = await Promise.all([manager.open(A), manager.open(A)]);
  assert.strictEqual(made.length, 1);
  assert.strictEqual(r1.entry, r2.entry);
});

test('the last panel closing stops a running turn, lets the conversation go and frees its lock', async () => {
  const { manager, made, locks } = setup();
  await manager.open(A);
  made[0].fire({ type: 'turnStart', at: 1 });
  const p1 = {}, p2 = {};
  manager.attach(A, p1);
  manager.attach(A, p2);
  assert.strictEqual(manager.panelOf(A), p2);
  manager.detach(A, p2);
  assert.strictEqual(manager.has(A), true);
  manager.detach(A, p1);
  assert.strictEqual(manager.has(A), false);
  assert.strictEqual(made[0].aborted, 1);
  assert.strictEqual(made[0].disposed, 1);
  assert.ok(!fs.existsSync(locks.file(A)));
  made[0].fire({ type: 'turnStart', at: 1 });
  assert.strictEqual(manager.snapshot(A), null, 'events after closing change nothing');
});

test('closing a stopped conversation aborts nothing', async () => {
  const { manager, made } = setup();
  await manager.open(A);
  const p = {};
  manager.attach(A, p);
  manager.detach(A, p);
  assert.strictEqual(made[0].aborted, 0);
  assert.strictEqual(made[0].disposed, 1);
});

test('send goes to the conversation; disposeAll stops running turns when asked', async () => {
  const { manager, made, locks } = setup();
  await manager.open(A);
  await manager.open(B);
  manager.send(A, 'hello');
  assert.deepStrictEqual(made[0].sent, ['hello']);
  assert.throws(() => manager.send('3f2b6c1e-0000-4000-8000-0000000000ff', 'x'), /not open/);
  made[1].fire({ type: 'turnStart', at: 1 });
  manager.disposeAll({ abort: true });
  assert.deepStrictEqual(manager.ids(), []);
  assert.deepStrictEqual(locks.held(), []);
  assert.strictEqual(made[0].aborted, 0, 'it was not running');
  assert.strictEqual(made[1].aborted, 1);
});

test('a window reload records the interrupted turn of a running conversation only', async () => {
  const { manager, made, interrupted } = setup();
  await manager.open(A);
  await manager.open(B);
  made[1].fire({ type: 'turnStart', at: 1 });
  manager.disposeAll({ abort: true });
  assert.deepStrictEqual(interrupted, [B], 'only the conversation with a running turn is recorded');
});

test('closing a tab with a running turn aborts it but does not record a reload interruption', async () => {
  const { manager, made, interrupted } = setup();
  await manager.open(A);
  made[0].fire({ type: 'turnStart', at: 1 });
  const p = {};
  manager.attach(A, p);
  manager.detach(A, p);
  assert.strictEqual(made[0].aborted, 1, 'the turn is still stopped');
  assert.deepStrictEqual(interrupted, [], 'the user closed the tab, so it is not a reload interruption');
});

test('a disposeAll that does not abort records no interruption', async () => {
  const { manager, made, interrupted } = setup();
  await manager.open(A);
  made[0].fire({ type: 'turnStart', at: 1 });
  manager.disposeAll();
  assert.strictEqual(made[0].aborted, 0);
  assert.deepStrictEqual(interrupted, []);
});

test('a conversation that fails to start gives its lock back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-sm-'));
  const locks = createLocks({ dir, pid: 1000 });
  const lines = [];
  const manager = createSessionManager({ locks, makeConversation: async () => { throw new Error('no provider'); },
    log: (l) => lines.push(l) });
  const r = await manager.open(A);
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /no provider/);
  assert.deepStrictEqual(locks.held(), []);
  assert.ok(lines.some((l) => l.includes('no provider')));
});

test('ids are checked', async () => {
  const { manager } = setup();
  assert.strictEqual(validId(A), true);
  assert.strictEqual(validId('ses_4f1d2a3b9ffeAbCdEf'), true, "OpenCode's ids");
  for (const bad of ['', '../x', 'a b', '-lead', '_lead', 'x'.repeat(201), null]) assert.strictEqual(validId(bad), false, String(bad));
  assert.strictEqual((await manager.open('../etc')).ok, false);
});

test('subscribe understands onEvent, a Node EventEmitter and on(fn)', () => {
  const seen = [];
  const vsStyle = { onEvent(fn) { this.fn = fn; return { dispose: () => { this.fn = null; } }; } };
  const off1 = subscribe(vsStyle, (e) => seen.push(['vs', e]));
  vsStyle.fn(1);
  off1();
  assert.strictEqual(vsStyle.fn, null);

  const node = new EventEmitter();
  const off2 = subscribe(node, (e) => seen.push(['node', e]));
  node.emit('event', 2);
  off2();
  node.emit('event', 3);

  let fn = null;
  const plain = { on(f) { fn = f; return () => { fn = null; }; } };
  const off3 = subscribe(plain, (e) => seen.push(['plain', e]));
  fn(4);
  off3();
  assert.strictEqual(fn, null);
  /* An emit() of its own does not make a conversation a Node EventEmitter (test/ui/fake-conversation.js has one). */
  let g = null;
  const both = { on(f) { g = f; return () => { g = null; }; }, emit() {} };
  const off4 = subscribe(both, (e) => seen.push(['both', e]));
  g(5);
  off4();
  assert.deepStrictEqual(seen, [['vs', 1], ['node', 2], ['plain', 4], ['both', 5]]);
  assert.strictEqual(typeof subscribe({}, () => {}), 'function');
});

test('a conversation whose turn ended with a background command or subagent still running is background until both end, then stopped', async () => {
  const { manager, made } = setup();
  await manager.open(A);
  const c = made[0];
  c.fire({ type: 'turnStart', turnId: 't1', at: 100 });
  c.fire({ type: 'background', id: 'call_1', kind: 'shell', title: 'npm test', status: 'running', pid: 4321, at: 110 });
  c.fire({ type: 'subagent', childId: 'ses_child', title: 'Look for the bug', status: 'running' });
  assert.strictEqual(manager.snapshot(A).activity, 'working', 'a turn runs: working, whatever runs beside it');
  c.fire({ type: 'turnEnd', reason: 'endTurn', at: 120 });
  const s = manager.snapshot(A);
  assert.strictEqual(s.activity, 'background');
  assert.deepStrictEqual(s.background, [
    { kind: 'command', id: 'call_1', title: 'npm test', pid: 4321, since: 110 },
    { kind: 'subagent', id: 'ses_child', title: 'Look for the bug', pid: 0, since: 5000 },
  ]);
  c.fire({ type: 'subagent', childId: 'ses_child', title: 'Look for the bug', status: 'done' });
  assert.strictEqual(manager.snapshot(A).activity, 'background', 'the command still runs');
  c.fire({ type: 'background', id: 'call_1', kind: 'shell', title: 'npm test', status: 'done', pid: 4321, at: 130 });
  assert.strictEqual(manager.snapshot(A).activity, 'stopped');
  assert.deepStrictEqual(manager.snapshot(A).background, []);
});

test('a message held in the chat tab\'s box makes a stopped conversation wait for the user; a turn or an approval outranks it', async () => {
  const { manager, made, changes } = setup();
  await manager.open(A);
  const c = made[0];
  changes.length = 0;
  manager.setHeld(A, true);
  assert.deepStrictEqual([manager.snapshot(A).activity, manager.snapshot(A).waitingFor], ['waiting', { kind: 'heldMessage' }]);
  manager.setHeld(A, true);
  assert.deepStrictEqual(changes, [A], 'holding it again changes nothing');
  c.fire({ type: 'turnStart', turnId: 't1', at: 100 });
  assert.deepStrictEqual([manager.snapshot(A).activity, manager.snapshot(A).waitingFor], ['working', undefined]);
  c.fire({ type: 'permission', requestId: 'p1', request: { tool: 'bash' } });
  assert.deepStrictEqual(manager.snapshot(A).waitingFor, { kind: 'permission', tool: 'bash' });
  c.fire({ type: 'permissionSettled', requestId: 'p1', decision: 'allowOnce' });
  c.fire({ type: 'turnEnd', reason: 'endTurn', at: 120 });
  assert.deepStrictEqual([manager.snapshot(A).activity, manager.snapshot(A).waitingFor], ['waiting', { kind: 'heldMessage' }], 'still held when the turn ends');
  manager.setDetached(A, 1);
  assert.strictEqual(manager.snapshot(A).activity, 'waiting', 'a held message outranks background work');
  manager.setHeld(A, false);
  assert.deepStrictEqual([manager.snapshot(A).activity, manager.snapshot(A).waitingFor], ['background', undefined]);
  manager.setHeld('ses_nobody', true);
  assert.strictEqual(manager.snapshot('ses_nobody'), null);
});

test('detached commands the chat tab found keep a stopped conversation in the background until none is left', async () => {
  const { manager, made, changes } = setup();
  await manager.open(A);
  const c = made[0];
  changes.length = 0;
  manager.setDetached(A, 2);
  assert.strictEqual(manager.snapshot(A).activity, 'background');
  assert.strictEqual(manager.snapshot(A).detached, 2);
  assert.deepStrictEqual(manager.snapshot(A).background, [], 'not work that a restart of OpenCode would stop');
  manager.setDetached(A, 2);
  assert.deepStrictEqual(changes, [A], 'the same count again changes nothing');
  c.fire({ type: 'turnStart', turnId: 't1', at: 100 });
  assert.strictEqual(manager.snapshot(A).activity, 'working');
  c.fire({ type: 'turnEnd', reason: 'endTurn', at: 120 });
  assert.strictEqual(manager.snapshot(A).activity, 'background');
  manager.setDetached(A, 0);
  assert.strictEqual(manager.snapshot(A).activity, 'stopped');
  manager.setDetached('ses_nobody', 3);
  assert.strictEqual(manager.snapshot('ses_nobody'), null);
});

test('a window reload keeps the messages each conversation has not given OpenCode, and a turn whose own message had not gone is not marked interrupted', async () => {
  const { manager, made, interrupted, unsent } = setup();
  const C = '3f2b6c1e-0000-4000-8000-00000000000c';
  await manager.open(A);
  await manager.open(B);
  await manager.open(C);
  const first = { text: 'Sent by the supervisor "Night" for the user:\nFirst.', extra: {} };
  const second = { text: 'Second.', extra: { images: [{ mediaType: 'image/png', data: 'AAAA' }] } };
  made[0].unsent = () => [first, second];
  made[1].unsent = () => [{ ...first, running: true }, second];
  made[2].unsent = () => [];
  for (const c of made) c.fire({ type: 'turnStart', at: 1 });
  manager.disposeAll({ abort: true });
  assert.deepStrictEqual(unsent, [[A, [first, second]], [B, [{ ...first, running: true }, second]]], 'only the conversations with messages left');
  assert.deepStrictEqual(interrupted, [A, C], "B's running turn had not reached OpenCode: its message is kept instead");
  assert.deepStrictEqual(made.map((c) => c.aborted), [1, 1, 1]);
});

test('closing a tab keeps none of the messages queued in its conversation', async () => {
  const { manager, made, unsent } = setup();
  await manager.open(A);
  made[0].unsent = () => [{ text: 'x', extra: {} }];
  made[0].fire({ type: 'turnStart', at: 1 });
  const p = {};
  manager.attach(A, p);
  manager.detach(A, p);
  assert.strictEqual(made[0].aborted, 1);
  assert.deepStrictEqual(unsent, []);
});

test('send passes the images and files of a message on to the conversation, and no second argument when there are none', async () => {
  const { manager, made } = setup();
  await manager.open(A);
  const calls = [];
  made[0].send = (...a) => { calls.push(a); return Promise.resolve(); };
  manager.send(A, 'one');
  manager.send(A, 'two', {});
  manager.send(A, 'three', { files: [{ path: '/w/a.txt' }] });
  assert.deepStrictEqual(calls, [['one'], ['two'], ['three', { files: [{ path: '/w/a.txt' }] }]]);
});
