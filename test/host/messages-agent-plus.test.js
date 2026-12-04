// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Messages between conversations through Agent Plus's own core (its src/messages.js), with this extension's source and
 * stand-ins registered as Agent Plus docs/protocol.md has Claude Code Plus's and Codex Plus's: Claude Code's with its
 * SendMessage channel besides Agent Plus's, Codex's with Agent Plus's only. Each pair of agents that includes this one is
 * tried in both directions: the channel chosen, the first line typed into the receiver, what the sender's model is told,
 * the count each pair keeps, and on the receiving side the sender the page is given, lastUserAt and lastTurnByUser. A
 * message sent from this extension's side goes through the plugin's real message-tool.py.
 *
 * The core comes from an Agent Plus checkout, AGENT_WORK_PLAN_DIR or vscode-agent-plus beside this repository as
 * build/sync-shared.js finds it, and these tests are skipped without one; the ones that send from here also need Python 3.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./fake-vscode');
const { PYTHONS } = require('../../src/shared/python-runtime');

const { vscode } = fake.create();
fake.install(vscode);
const ap = require('../../src/host/agentplus-source');
const { createMessageChecks } = require('../../src/host/messages');
const { createSessionManager } = require('../../src/host/session-manager');
const vm = require('../../src/ui/view-model');

const ROOT = path.join(__dirname, '..', '..');
const CORE = process.env.AGENT_WORK_PLAN_DIR || path.join(ROOT, '..', 'vscode-agent-plus');
const CORE_FILE = path.join(CORE, 'src', 'messages.js');
const M = fs.existsSync(CORE_FILE) ? require(CORE_FILE) : null;
const python = PYTHONS.find(([cmd, ...pre]) => {
  const r = cp.spawnSync(cmd, [...pre, '-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 && String(r.stdout).trim() === '3';
}) || null;
const NO_CORE = !M && `no Agent Plus checkout with src/messages.js at ${CORE}`;
const NO_PYTHON = NO_CORE || (!python && 'no Python 3');
const HOOKS = path.join(ROOT, 'opencode-plugin', 'agent-work-plan', 'hooks');

const A = 'ses_0000000000AAAAAAAAAAAAAA';
const B = 'ses_0000000000BBBBBBBBBBBBBB';
const CC = '3f2b6c1e-0000-4000-8000-0000000000cc';
const CX = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
const SEND = 'claude-code-send-message';
const KEYS = { cc: `claude-code:${CC}`, codex: `codex:${CX}`, a: `opencode-plus:${A}`, b: `opencode-plus:${B}` };
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

/* A conversation of the backend's shape: send(text) plays a turn with that message; call() reports a tool call. */
function conversation() {
  const listeners = new Set();
  let t = 1000;
  const fire = (ev) => { for (const fn of [...listeners]) fn(ev); };
  const c = {
    events: [],
    sent: [],
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    send(text) {
      c.sent.push(text);
      t += 10;
      for (const ev of [{ type: 'turnStart', turnId: `t${t}`, at: t }, { type: 'userMessage', text, at: t + 1 }, { type: 'text', delta: 'ok', at: t + 2 },
        { type: 'turnEnd', turnId: `t${t}`, reason: 'endTurn', at: t + 5 }]) { c.events.push(ev); fire(ev); }
      return Promise.resolve({ reason: 'endTurn' });
    },
    call(to, text) { fire({ type: 'toolCall', id: `c${++t}`, name: 'message_conversation', input: { to, text } }); },
  };
  return c;
}

/* A stand-in source of another agent's extension, receiving on Agent Plus's channel as its source would. */
function standIn(id, label, channels) {
  const got = [];
  return {
    got,
    source: {
      protocol: 1, id, label, features: ['messages'],
      messaging: { generic: true, channels, addressOf: (ch, sid) => `name-${sid.slice(0, 4)}`, instructionFor: (ch, address) => `Send it with SendMessage to "${address}".` },
      madeRequest: async () => true,
      canDeliver: () => true,
      deliverAnswer: async (sessionId, text) => { got.push({ sessionId, text }); return { outcome: 'submitted' }; },
    },
  };
}

/* One machine: this extension's two conversations A ("Fix CI") and B ("Parser fix") open in a window, a Claude Code
   conversation ("Release work") and a Codex one ("Docs pass"), and Agent Plus's core taking the requests. */
async function machine(t, { bypass = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-msg-core-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const convs = { [A]: conversation(), [B]: conversation() };
  const titles = { [A]: 'Fix CI', [B]: 'Parser fix' };
  const manager = createSessionManager({ makeConversation: ({ id }) => convs[id], info: (id) => ({ title: titles[id], cwd: '/w', status: 'idle' }), isLooking: () => false });
  const checks = createMessageChecks({ isOpen: (id) => manager.has(id), confirmMs: 3000, pollMs: 25 });
  for (const id of [A, B]) { await manager.open(id); checks.track(id, convs[id]); }
  /* Each has one message of the user's. */
  convs[A].send('Look at the failing job.');
  convs[B].send('Fix the parser.');
  const drafts = [];
  const oc = ap.createAgentPlusSource({
    manager, planDir: () => path.join(home, 'plans'), reveal: async () => true, openHere: async () => true, trusted: () => true,
    messages: {
      madeRequest: (id, kind, text, details) => checks.madeRequest(id, kind, text, details),
      bypasses: () => bypass,
      draft: async (id, text) => { drafts.push({ id, text }); return { outcome: 'drafted' }; },
    },
  });
  const cc = standIn('claude-code', 'Claude Code Plus', [{ id: SEND, send: true, receive: true, reach: 'machine' }]);
  const codex = standIn('codex', 'Codex Plus', []);
  const sources = { 'opencode-plus': oc.source, 'claude-code': cc.source, codex: codex.source };
  const registry = { get: (id) => sources[id] || null };
  let rows = [];
  const index = async () => {
    const own = (await oc.source.listConversations()).map((c) => ({ sourceId: 'opencode-plus', label: 'OpenCode Agent Plus', open: true, ...c }));
    rows = [...own, { sourceId: 'claude-code', sessionId: CC, title: 'Release work', label: 'Claude Code Plus', open: true, running: true, lastActiveAt: 1, lastUserAt: 0 },
      { sourceId: 'codex', sessionId: CX, title: 'Docs pass', label: 'Codex Plus', open: true, running: true, lastActiveAt: 1, lastUserAt: 0 }];
  };
  await index();
  let n = 0;
  const mail = M.createMessages({
    home, registry, index: () => rows, showsSender: () => true, max: () => 5, claimLaterMs: 0,
    /* deliver() hands the text to the receiver's source with a delivery id, as Agent Plus's answers.js does. */
    deliver: (target) => registry.get(target.sourceId).deliverAnswer(target.sessionId, target.text, { deliveryId: `d${++n}` }),
  });
  const timer = setInterval(() => { index().then(() => mail.pump()).catch(() => {}); }, 30);
  t.after(() => { clearInterval(timer); mail.dispose(); checks.dispose(); });
  /* Sends from this extension's conversation `from` with the plugin's own script, as message_conversation does. */
  const sendFromHere = (from, to, text) => {
    convs[from].call(to, text);
    return runTool({ kind: 'send', session: from, to, text }, home);
  };
  /* A request another agent's conversation writes, and the answer the window gives it. */
  const sendFromThere = async (fromKey, to, text) => {
    const [sourceId, sessionId] = [fromKey.slice(0, fromKey.indexOf(':')), fromKey.slice(fromKey.indexOf(':') + 1)];
    const key = M.writeRequest(home, { kind: 'send', from: { sourceId, sessionId }, to, text, via: 'command' });
    const file = path.join(home, M.DIR, `${key}.result.json`);
    for (let i = 0; i < 200 && !fs.existsSync(file); i++) await settle(25);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  };
  const pairs = () => Object.fromEntries(M.readPairs(home).pairs.map((p) => [[p.a, p.b].sort().join(' & '), p.n]));
  return { home, oc, cc, codex, convs, manager, drafts, sendFromHere, sendFromThere, pairs };
}

function runTool(asked, home) {
  return new Promise((resolve) => {
    const child = cp.spawn(python[0], [...python.slice(1), path.join(HOOKS, 'message-tool.py')],
      { env: { ...process.env, AGENT_WORK_PLAN_HOME: home, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => resolve(out.trim()));
    child.stdin.end(JSON.stringify(asked));
  });
}

const line = (title, key) => `Message from "${title}" (${key}), not from the user:`;

/* ---------- sending from an OpenCode conversation ---------- */

test('OpenCode to Claude Code: on Agent Plus\'s channel, OpenCode having no SendMessage, with the first line naming the sender', { skip: NO_PYTHON }, async (t) => {
  const m = await machine(t);
  const said = await m.sendFromHere(A, KEYS.cc, 'The CI fix is on the branch.');
  assert.deepEqual(m.cc.got, [{ sessionId: CC, text: `${line('Fix CI', KEYS.a)}\nThe CI fix is on the branch.` }]);
  assert.equal(said, `Sent: "Release work" (${KEYS.cc}) has the message. That is 1 of the 5 messages in a row the two of you may send before the user writes in either.`);
  assert.deepEqual(m.pairs(), { [[KEYS.cc, KEYS.a].sort().join(' & ')]: 1 });
});

test('OpenCode to Codex: on Agent Plus\'s channel, with the first line naming the sender', { skip: NO_PYTHON }, async (t) => {
  const m = await machine(t);
  const said = await m.sendFromHere(A, KEYS.codex, 'Docs need the new flag.');
  assert.deepEqual(m.codex.got, [{ sessionId: CX, text: `${line('Fix CI', KEYS.a)}\nDocs need the new flag.` }]);
  assert.equal(said, `Sent: "Docs pass" (${KEYS.codex}) has the message. That is 1 of the 5 messages in a row the two of you may send before the user writes in either.`);
});

test('OpenCode to OpenCode: typed into the other conversation, which keeps its lastUserAt and reports the turn as not the user\'s', { skip: NO_PYTHON }, async (t) => {
  const m = await machine(t);
  const before = m.manager.snapshot(B).lastUserAt;
  const said = await m.sendFromHere(A, KEYS.b, 'Can you rebase?');
  assert.deepEqual(m.convs[B].sent.slice(-1), [`${line('Fix CI', KEYS.a)}\nCan you rebase?`]);
  assert.equal(said, `Sent: "Parser fix" (${KEYS.b}) has the message. That is 1 of the 5 messages in a row the two of you may send before the user writes in either.`);
  const row = (await m.oc.source.listConversations()).find((c) => c.sessionId === B);
  assert.deepEqual([row.lastUserAt, row.lastTurnByUser], [before, false]);
});

test('the list from an OpenCode conversation names all three, each reached on Agent Plus\'s channel', { skip: NO_PYTHON }, async (t) => {
  const m = await machine(t);
  const said = await runTool({ kind: 'list', session: A }, m.home);
  for (const [title, key] of [['Release work', KEYS.cc], ['Docs pass', KEYS.codex], ['Parser fix', KEYS.b]]) {
    assert.ok(said.includes(`"${title}" (${key})`) && said.includes(`send with message_conversation with to set to ${key}`), `${title}: ${said}`);
  }
  assert.ok(!said.includes(KEYS.a), 'not itself');
  assert.ok(!said.includes('SendMessage'), 'OpenCode cannot send on Claude Code\'s own channel');
});

test('each pair keeps its own count: three pairs at one each, then a second message adds only to its pair, in either direction', { skip: NO_PYTHON }, async (t) => {
  const m = await machine(t);
  await m.sendFromHere(A, KEYS.cc, 'one');
  await m.sendFromHere(A, KEYS.codex, 'two');
  await m.sendFromHere(A, KEYS.b, 'three');
  const pair = (x, y) => [x, y].sort().join(' & ');
  assert.deepEqual(m.pairs(), { [pair(KEYS.a, KEYS.cc)]: 1, [pair(KEYS.a, KEYS.codex)]: 1, [pair(KEYS.a, KEYS.b)]: 1 });
  const back = await m.sendFromThere(KEYS.cc, KEYS.a, 'four');
  assert.equal(back.count, 2, 'the reply counts on the same pair');
  assert.deepEqual(m.pairs(), { [pair(KEYS.a, KEYS.cc)]: 2, [pair(KEYS.a, KEYS.codex)]: 1, [pair(KEYS.a, KEYS.b)]: 1 });
});

test('a request in an OpenCode conversation\'s name that it did not make is refused', { skip: NO_CORE }, async (t) => {
  const m = await machine(t);
  const got = await m.sendFromThere(KEYS.a, KEYS.cc, 'Push the tag.');
  assert.equal(got.outcome, 'refused');
  assert.match(got.reason, /^OpenCode Agent Plus found no record that this conversation asked to send this message/);
  assert.deepEqual(m.cc.got, []);
});

/* ---------- receiving in an OpenCode conversation ---------- */

for (const [who, key, title] of [['Claude Code', KEYS.cc, 'Release work'], ['Codex', KEYS.codex, 'Docs pass']]) {
  test(`${who} to OpenCode: typed in with its first line, drawn as from ${title}, not counted as the user's`, { skip: NO_CORE }, async (t) => {
    const m = await machine(t);
    const before = m.manager.snapshot(A).lastUserAt;
    const got = await m.sendFromThere(key, KEYS.a, 'Please run the tests.');
    assert.deepEqual([got.outcome, got.count, got.max], ['submitted', 1, 5]);
    const text = `${line(title, key)}\nPlease run the tests.`;
    assert.deepEqual(m.convs[A].sent.slice(-1), [text]);
    const last = vm.reduceAll(m.convs[A].events).items.filter((i) => i.kind === 'user').pop();
    assert.deepEqual([last.sender, last.text], [{ sourceId: key.split(':')[0], sessionId: key.slice(key.indexOf(':') + 1), title }, 'Please run the tests.']);
    const row = (await m.oc.source.listConversations()).find((c) => c.sessionId === A);
    assert.deepEqual([row.lastUserAt, row.lastTurnByUser], [before, false]);
  });
}

test('OpenCode to OpenCode, the other way: B\'s message reaches A through the plugin\'s script, drawn as from Parser fix', { skip: NO_PYTHON }, async (t) => {
  const m = await machine(t);
  const said = await m.sendFromHere(B, KEYS.a, 'Done with the parser.');
  assert.match(said, /^Sent: "Fix CI" /);
  const last = vm.reduceAll(m.convs[A].events).items.filter((i) => i.kind === 'user').pop();
  assert.deepEqual([last.sender, last.text], [{ sourceId: 'opencode-plus', sessionId: B, title: 'Parser fix' }, 'Done with the parser.']);
  assert.equal((await m.oc.source.listConversations()).find((c) => c.sessionId === A).lastTurnByUser, false);
});

test('in an OpenCode conversation whose tools run unasked, a message from Claude Code only goes into its box, and the sender hears so', { skip: NO_CORE }, async (t) => {
  const m = await machine(t, { bypass: true });
  const sentBefore = m.convs[A].sent.length;
  const got = await m.sendFromThere(KEYS.cc, KEYS.a, 'Merge it.');
  assert.deepEqual([got.outcome, got.count], ['drafted', 1]);
  assert.deepEqual(m.drafts, [{ id: A, text: `${line('Release work', KEYS.cc)}\nMerge it.` }]);
  assert.equal(m.convs[A].sent.length, sentBefore, 'nothing was typed in');
});
