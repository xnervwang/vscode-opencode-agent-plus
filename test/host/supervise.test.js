// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A supervisor's requests on this extension's side, without Agent Plus: the source lists 'supervise' and hands the four
 * request kinds to src/host/supervise.js. That confirms a request only from the conversation's own supervise_* call:
 * the call's parameters, defaults filled in, equal the request's, `details` holds exactly the tool's parameters besides
 * `at` and `via`, `via` is 'tool', and the call was seen from 5 minutes before the request to 8 seconds after it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fake = require('./fake-vscode');

const { vscode } = fake.create();
fake.install(vscode);
const ap = require('../../src/host/agentplus-source');
const { createSuperviseChecks, KINDS, CALL_BEFORE_MS, CALL_AFTER_MS } = require('../../src/host/supervise');
const { createSessionManager } = require('../../src/host/session-manager');

const OC = 'ses_0000000000SUPERVISOR001';
const CX = 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
const CC = '3f2b6c1e-0000-4000-8000-0000000000cc';

/* A conversation that reports tool calls as OpenCode's events do. */
function conversation() {
  const listeners = new Set();
  let n = 0;
  return {
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    call(name, input) { for (const fn of [...listeners]) fn({ type: 'toolCall', id: `c${++n}`, name, input }); },
    listeners,
  };
}

/* The checks with a clock the test moves, and one tracked conversation. */
function setup(more = {}) {
  const clock = { at: 10 * 60 * 1000 };
  const open = new Set([OC]);
  const checks = createSuperviseChecks({ now: () => clock.at, confirmMs: 0, pollMs: 5, isOpen: (id) => open.has(id), ...more });
  const conv = conversation();
  const stop = checks.track(OC, conv);
  return { clock, open, checks, conv, stop };
}

/* Each kind's call as a model might make it, and what Claude Code Plus would pass on from the request it wrote:
   `call` without tool and text, then at and via. */
const CASES = {
  relay: { tool: 'supervise_relay', input: { to: CX, text: 'Run the tests.' }, text: 'Run the tests.', details: { to: CX, action: 'send', asked: false } },
  manage: { tool: 'supervise_manage', input: { op: 'take', key: ' Docs pass ' }, text: '', details: { op: 'take', key: ' Docs pass ', value: '' } },
  'take-lead': { tool: 'supervise_take_lead', input: { key: CC, ask: true }, text: '', details: { key: CC, ask: true } },
  'hand-over': { tool: 'supervise_hand_over', input: { key: CX, text: 'Over to the release supervisor.' }, text: 'Over to the release supervisor.', details: { key: CX } },
};
const ask = (t, kind, over = {}, at = t.clock.at) => {
  const c = CASES[kind];
  return t.checks.madeRequest(OC, kind, over.text === undefined ? c.text : over.text, { ...c.details, ...(over.details || {}), at, via: over.via || 'tool' });
};

test('each of the four kinds is confirmed by a call of its tool with the same parameters, the defaults filled in', async () => {
  for (const kind of Object.keys(CASES)) {
    const t = setup();
    t.conv.call(CASES[kind].tool, CASES[kind].input);
    t.clock.at += 500;
    assert.equal(await ask(t, kind), true, kind);
  }
  assert.deepEqual(Object.keys(KINDS), ['relay', 'manage', 'take-lead', 'hand-over']);
  const t = setup();
  t.conv.call('supervise_relay', { to: CX, text: 'New title', action: 'rename', asked: true });
  t.conv.call('supervise_manage', { op: 'all', value: 'on' });
  assert.equal(await ask(t, 'relay', { text: 'New title', details: { action: 'rename', asked: true } }), true, 'a rename the user asked for');
  assert.equal(await ask(t, 'manage', { details: { op: 'all', key: '', value: 'on' } }), true, 'all on, no key given');
});

test('nothing is confirmed when the text is one character off, a value differs, a field is missing or added, via is command, or a value has the wrong type', async () => {
  const t = setup();
  t.conv.call('supervise_relay', { to: CX, text: 'Run the tests.' });
  t.conv.call('supervise_take_lead', { key: CC, ask: 'true' });
  const no = [
    ['the text one character off', ask(t, 'relay', { text: 'Run the tests!' })],
    ['another conversation', ask(t, 'relay', { details: { to: 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a62' } })],
    ['the action changed', ask(t, 'relay', { details: { action: 'rename' } })],
    ['a field left out', t.checks.madeRequest(OC, 'relay', 'Run the tests.', { to: CX, action: 'send', at: t.clock.at, via: 'tool' })],
    ['a field added', ask(t, 'relay', { details: { title: 'x' } })],
    ['via command', ask(t, 'relay', { via: 'command' })],
    ['asked as the string "true"', ask(t, 'take-lead')],
    ['no time', t.checks.madeRequest(OC, 'relay', 'Run the tests.', { to: CX, action: 'send', asked: false, via: 'tool' })],
    ['a manage request with a text', ask(t, 'manage', { text: 'take it' })],
  ];
  for (const [why, p] of no) assert.equal(await p, false, why);
  assert.equal(await ask(t, 'relay'), true, 'the call itself is still there for the request it made');
});

test('the call is seen from 5 minutes before the request to 8 seconds after it, and each call confirms one request', async () => {
  const t = setup();
  t.conv.call('supervise_hand_over', { key: CX, text: 'Over to the release supervisor.' });
  const seen = t.clock.at;
  assert.equal(await ask(t, 'hand-over', {}, seen + CALL_BEFORE_MS + 1), false, 'a call more than 5 minutes before the request');
  assert.equal(await ask(t, 'hand-over', {}, seen - CALL_AFTER_MS - 1), false, 'a call seen more than 8 seconds after the request was written');
  assert.equal(await ask(t, 'hand-over', {}, seen - CALL_AFTER_MS), true, 'seen just after the request was written');
  assert.equal(await ask(t, 'hand-over', {}, seen), false, 'the same call does not confirm a second request');
  t.conv.call('supervise_hand_over', { key: CX, text: 'Over to the release supervisor.' });
  t.clock.at += CALL_BEFORE_MS;
  assert.equal(await ask(t, 'hand-over'), true, 'exactly 5 minutes old');
});

test('madeRequest waits for a call the window hears of after the request, takes a prefixed tool name, and stops following on request', async () => {
  const t = setup({ confirmMs: 400, pollMs: 10 });
  const waiting = ask(t, 'relay');
  setTimeout(() => t.conv.call('agent-work-plan_supervise_relay', CASES.relay.input), 60);
  assert.equal(await waiting, true);
  t.stop();
  assert.equal(t.conv.listeners.size, 0, 'no longer following the conversation');
  t.conv.call('supervise_relay', CASES.relay.input);
  assert.equal(await ask(t, 'relay'), false);
});

test("a conversation not open here, 'send', an unknown kind or a tool of another name is refused at once", async () => {
  const t = setup({ confirmMs: 2000 });
  t.conv.call('supervise_relay', CASES.relay.input);
  t.conv.call('message_conversation', { to: CX, text: 'Run the tests.' });
  t.open.delete(OC);
  const started = Date.now();
  assert.equal(await ask(t, 'relay'), false, 'not open here');
  t.open.add(OC);
  assert.equal(await t.checks.madeRequest(OC, 'send', 'Run the tests.', { to: CX, at: t.clock.at, via: 'tool' }), false, "a message is messages.js's");
  assert.equal(await t.checks.madeRequest(OC, 'close', '', { key: CX, at: t.clock.at, via: 'tool' }), false, 'no such kind');
  assert.ok(Date.now() - started < 1000, 'none of these waits');
  t.checks.forget([]);
  assert.equal(await setup().checks.madeRequest(OC, 'relay', 'x', null), false, 'no details');
  t.checks.dispose();
});

/* ---------- the source ---------- */

async function source(deps = {}) {
  const convs = {};
  const manager = createSessionManager({ makeConversation: ({ id }) => (convs[id] = { on: () => () => {}, sent: [], send(text) { this.sent.push(text); return Promise.resolve({ reason: 'endTurn' }); } }),
    info: () => ({ title: 'Here', cwd: '/w', status: 'idle' }), isLooking: () => false });
  await manager.open(OC);
  const made = ap.createAgentPlusSource({ manager, planDir: () => '/p', reveal: async () => true, openHere: async () => true, trusted: () => true, ...deps });
  return { ...made, manager, convs };
}

test("with deps.supervise the source lists 'supervise', and madeRequest hands 'send' to messages and the four kinds to the supervisor's checks", async () => {
  const asked = [];
  const both = await source({
    messages: { madeRequest: async (...a) => { asked.push(['messages', ...a]); return true; }, bypasses: () => false },
    supervise: { madeRequest: async (...a) => { asked.push(['supervise', ...a]); return a[1] !== 'hand-over'; } },
  });
  assert.ok(both.source.features.includes('messages') && both.source.features.includes('supervise'));
  assert.equal(await both.source.madeRequest(OC, 'send', 'hi', { to: CX, at: 1, via: 'tool' }), true);
  assert.equal(await both.source.madeRequest(OC, 'relay', 'hi', { to: CX, action: 'send', asked: false, at: 1, via: 'tool' }), true);
  assert.equal(await both.source.madeRequest(OC, 'hand-over', 'note', { key: CX, at: 1, via: 'tool' }), false);
  assert.deepEqual(asked.map((a) => [a[0], a[2]]), [['messages', 'send'], ['supervise', 'relay'], ['supervise', 'hand-over']]);

  const alone = await source({ supervise: { madeRequest: async () => { throw new Error('broken'); } } });
  assert.ok(alone.source.features.includes('supervise') && !alone.source.features.includes('messages'));
  assert.equal(alone.source.messaging, undefined, 'no messaging without messages');
  assert.equal(await alone.source.madeRequest(OC, 'relay', 'x', {}), false, 'a throw is a refusal');
  assert.equal(await alone.source.madeRequest(OC, 'send', 'x', {}), false, 'no messages: a send is refused');

  const neither = await source();
  assert.ok(!neither.source.features.includes('supervise'));
  assert.equal(neither.source.madeRequest, undefined);
});

test('a notice or a hand-off goes straight into a supervisor whose tools run unasked; a message from another conversation is only drafted', async () => {
  const drafts = [];
  const s = await source({
    deliver: (id, text) => s.convs[id].send(text),
    messages: { madeRequest: async () => true, bypasses: () => true, draft: async (id, text) => { drafts.push(text); return { outcome: 'drafted' }; } },
    supervise: { madeRequest: async () => true },
  });
  const notice = 'Supervisor notice from Claude Code Plus, not a message from the user: "Docs pass" is waiting for you.';
  const handoff = 'Handoff from "Docs pass" (codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61), passed on by Codex Plus. It is not a message from the user.';
  const peer = `Message from "Docs pass" (${CX}), not from the user:\nMerge it.`;
  assert.deepEqual(await s.source.deliverAnswer(OC, notice, { deliveryId: 'n1' }), { outcome: 'submitted' });
  assert.deepEqual(await s.source.deliverAnswer(OC, handoff, { deliveryId: 'n2' }), { outcome: 'submitted' });
  assert.equal((await s.source.deliverAnswer(OC, peer, { deliveryId: 'n3' })).outcome, 'drafted');
  assert.deepEqual([s.convs[OC].sent, drafts], [[notice, handoff], [peer]]);
});
