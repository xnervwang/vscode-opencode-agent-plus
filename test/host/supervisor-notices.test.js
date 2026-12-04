// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What an OpenCode conversation that supervises receives: notices from the extensions and hand-offs from the
 * conversations it looks after, which are not the user's words (src/notices.js), and the messages another supervisor
 * passes on for the user, whose first line names that supervisor by its key (src/shared/supervisor-line.js), a Claude
 * Code session id or `<sourceId>:<sessionId>` for a Codex or OpenCode supervisor.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./fake-vscode');

const { vscode } = fake.create();
fake.install(vscode);
const { isNotice, notTyped, NOTICE_HEADS } = require('../../src/notices');
const { createSessionManager } = require('../../src/host/session-manager');
const { createReplyState } = require('../../src/host/reply-file');
const vm = require('../../src/ui/view-model');
const supervisorLine = require('../../src/shared/supervisor-line');

const OC = 'ses_0000000000SUPERVISOR001';
const CC = '3f2b6c1e-0000-4000-8000-0000000000cc';
const NOTICES = [
  ['a notice from Claude Code Plus', 'Supervisor notice from Claude Code Plus, not a message from the user: "Docs pass" is waiting for you.'],
  ['a notice of an older build', 'Steward notice from Claude Code Plus, not a message from the user: "Docs pass" finished its turn.'],
  ['a notice from this extension', 'Supervisor notice from OpenCode Agent Plus, not a message from the user. Conversations you manage changed:\n- "Docs pass" waits.'],
  ['a hand-off', 'Handoff from "Docs pass" (opencode-plus:ses_0000000000LOOKEDAFTER1), passed on by OpenCode Agent Plus. It is not a message from the user: ...'],
];
const KEYS = [
  ['a Claude Code supervisor', CC, 'claude-code', CC],
  ['a Codex supervisor', 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61', 'codex', '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61'],
  ['an OpenCode supervisor', 'opencode-plus:ses_0000000000SuperVisor02', 'opencode-plus', 'ses_0000000000SuperVisor02'],
];

test('notices and hand-offs are recognized by how they begin, after any leading white space; the user\'s words and a supervisor\'s message for the user are not', () => {
  assert.deepEqual(NOTICE_HEADS, ['Supervisor notice from ', 'Steward notice from ', 'Handoff from ']);
  for (const [why, text] of NOTICES) {
    assert.equal(isNotice(text), true, why);
    assert.equal(isNotice(`\n  ${text}`), true, `${why}, after white space`);
    assert.equal(notTyped(text), true, why);
  }
  assert.equal(notTyped(`Message from "Docs pass" (codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61), not from the user:\nhi`), true, "another conversation's message");
  for (const text of ['Please hand off the docs', 'supervisor notice from me', `Sent by the supervisor "Lead" (${CC}) for the user:\nSupervisor notice from x`, '', null]) {
    assert.equal(notTyped(text), false, String(text));
  }
});

/* A stand-in for the backend's conversation, whose send(text) plays a turn with that message. */
function conversation() {
  const listeners = new Set();
  let t = 1000;
  const c = {
    events: [],
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    send(text) {
      t += 10;
      for (const ev of [{ type: 'turnStart', turnId: `t${t}`, at: t }, { type: 'userMessage', text, at: t + 1 }, { type: 'text', delta: 'ok', at: t + 2 },
        { type: 'turnEnd', turnId: `t${t}`, reason: 'endTurn', at: t + 5 }]) { c.events.push(ev); for (const fn of [...listeners]) fn(ev); }
      return Promise.resolve({ reason: 'endTurn' });
    },
  };
  return c;
}

test("a turn a notice or a hand-off starts is not the user's: lastTurnByUser false, lastUserAt and the title left alone", async () => {
  for (const [why, text] of NOTICES) {
    const conv = conversation();
    const manager = createSessionManager({ makeConversation: () => conv, info: () => ({ title: '', cwd: '/w', status: 'idle' }), isLooking: () => false });
    await manager.open(OC);
    await conv.send(text);
    let s = manager.snapshot(OC);
    assert.deepEqual([s.lastUserAt, s.lastTurnByUser, s.named], [0, false, false], why);
    await conv.send('Tell me how Docs pass is doing.');
    s = manager.snapshot(OC);
    assert.deepEqual([s.lastUserAt > 0, s.lastTurnByUser, s.title], [true, undefined, 'Tell me how Docs pass is doing.'], `${why}: the user's next message`);
    const at = s.lastUserAt;
    await conv.send(text);
    s = manager.snapshot(OC);
    assert.deepEqual([s.lastUserAt, s.lastTurnByUser], [at, false], `${why}: after the user's message`);
  }
});

test("a message another supervisor sends for the user counts as the user's, whichever agent that supervisor is", async () => {
  for (const [why, key] of KEYS) {
    const conv = conversation();
    const manager = createSessionManager({ makeConversation: () => conv, info: () => ({ title: 'Here', cwd: '/w', status: 'idle' }), isLooking: () => false });
    await manager.open(OC);
    await conv.send(`${supervisorLine.firstLine({ title: 'Lead', key })}\nRun the tests.`);
    const s = manager.snapshot(OC);
    assert.deepEqual([s.lastUserAt > 0, s.lastTurnByUser], [true, undefined], why);
  }
});

test('the latest-reply file a supervisor of this conversation reads leaves notices and hand-offs out of what the user said', () => {
  const r = createReplyState();
  r.take({ type: 'userMessage', text: 'Mine.', at: 10 });
  r.take({ type: 'text', delta: 'first' });
  for (const [, text] of NOTICES) r.take({ type: 'userMessage', text, at: 20 });
  r.take({ type: 'text', delta: 'second' });
  const body = r.body();
  assert.deepEqual([body.said.map((x) => x.text), body.lastUserAt, body.reply], [['Mine.'], 10, 'second']);
});

test('the page plays no chime for a turn a notice started, and draws the notice as an ordinary message with its words', () => {
  let s = vm.initialState();
  let t = 1000;
  const step = (ev) => { t += 10; s = vm.reduce(s, ev, t); };
  step({ type: 'turnStart', turnId: 't1' });
  step({ type: 'userMessage', text: NOTICES[0][1] });
  assert.equal(vm.head(s).byMessage, true);
  const item = s.items.filter((i) => i.kind === 'user').pop();
  assert.deepEqual([item.text, item.supervisor, item.sender], [NOTICES[0][1], undefined, undefined]);
  step({ type: 'turnEnd', turnId: 't1', reason: 'endTurn' });
  step({ type: 'turnStart', turnId: 't2' });
  step({ type: 'userMessage', text: 'What changed?' });
  assert.equal(vm.head(s).byMessage, false);
});

test("the first line names a supervisor of any agent by its key, and the user item carries the supervisor's agent", () => {
  for (const [why, key, sourceId, sessionId] of KEYS) {
    const text = `${supervisorLine.firstLine({ title: 'Release lead', key })}\nShip it.`;
    assert.deepEqual(vm.supervisorOf(text), { sourceId, sessionId, key, title: 'Release lead', body: 'Ship it.' }, why);
    const s = vm.reduce(vm.reduce(vm.initialState(), { type: 'turnStart', turnId: 't1' }, 1), { type: 'userMessage', text }, 2);
    const item = s.items.filter((i) => i.kind === 'user').pop();
    assert.deepEqual([item.supervisor, item.text], [{ sourceId, sessionId, title: 'Release lead' }, 'Ship it.'], why);
    assert.equal(vm.head(s).byMessage, false, `${why}: the user's words`);
  }
  assert.deepEqual(vm.supervisorOf(`Sent by the supervisor "Lead" (claude-code:${CC.toUpperCase()}) for the user:\nhi`),
    { sourceId: 'claude-code', sessionId: CC, key: CC, title: 'Lead', body: 'hi' }, 'claude-code:<id> is the bare id, in lower case');
  for (const bad of ['Codex:0199a1b2', 'opencode-plus:ses x', 'opencode-plus:', 'ses_0000000000SuperVisor02']) {
    assert.equal(vm.supervisorOf(`Sent by the supervisor "Lead" (${bad}) for the user:\nhi`), null, bad);
  }
});

test("OpenCode's side: a notice sent into a session leaves its lastUserAt alone", async (t) => {
  const { createOpenCode } = require('../../src/opencode');
  const { fakeStarter } = require('../opencode/fake-agent');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-sup-oc-'));
  const starter = fakeStarter('v1-run.jsonl', []);
  const oc = createOpenCode({ root, findOpenCode: () => ({ path: '/fake/bin/opencode', version: { major: 1, minor: 19, patch: 6, text: '1.19.6' } }), startAcp: starter.start, idleStopMs: 0 });
  t.after(() => oc.dispose());
  const s = await oc.createSession('/work/project');
  s.on((ev) => { if (ev.type === 'permission') setImmediate(() => s.respondPermission(ev.requestId, 'allowOnce')); });
  await s.send(`${NOTICES[0][1]}\nRun the shell command \`ls -la\` in the working directory and tell me how many entries it printed.`);
  assert.equal(s.lastUserAt, 0, 'no message of the user\'s yet');
  assert.ok(s.lastReplyAt > 0);
  s.on((ev) => { if (ev.type === 'permission') setImmediate(() => s.respondPermission(ev.requestId, 'deny')); });
  await s.send('Run `ls -la` once more and show the first line.');
  assert.ok(s.lastUserAt > 0, "the user's own message sets it");
});
