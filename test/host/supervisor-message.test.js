// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Tests for the host side of a supervisor's message (src/host/agentplus-source.js deliver,
 * src/host/conversation-links.js openSession): a delivered message reaches the conversation without any message box
 * and is refused while the conversation waits for the user, and the badge's link finds the supervisor by its id alone.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fake = require('./fake-vscode');

const { vscode } = fake.create();
fake.install(vscode);
const ap = require('../../src/host/agentplus-source');
const links = require('../../src/host/conversation-links');

const A = 'ses_target0000000001';
const SUP = '5b1f0c2e-7d3a-4e8b-9c41-2a6d8e0f1b73';
const TEXT = `Sent by the supervisor "Fleet lead" (${SUP}) for the user:\nRun the tests.`;
const settle = (ms = 10) => new Promise((r) => setTimeout(r, ms));

function source(rows, deliver) {
  const sent = [];
  const manager = {
    has: (id) => id in rows,
    list: () => Object.values(rows),
    snapshot: (id) => rows[id] || null,
    panelOf: () => null,
    send(id, text) { sent.push(['send', id, text]); },
  };
  const made = ap.createAgentPlusSource({ manager, planDir: () => '/plans', reveal: async () => true, openHere: async () => true, trusted: () => true,
    ...(deliver ? { deliver: (id, text) => sent.push(['deliver', id, text]) } : {}) });
  return { ...made, sent };
}

test("a delivered message goes through the window's deliver when there is one, and through manager.send otherwise", async () => {
  const withPage = source({ [A]: { sessionId: A, activity: 'working' } }, true);
  assert.deepEqual(await withPage.source.deliverAnswer(A, TEXT, { deliveryId: 'd1' }), { outcome: 'submitted' });
  assert.deepEqual(withPage.sent, [['deliver', A, TEXT]], 'the whole text, first line and all, and nothing else');
  assert.deepEqual(await withPage.source.deliverAnswer(A, TEXT, { deliveryId: 'd1' }), { outcome: 'submitted' });
  assert.equal(withPage.sent.length, 1, 'a repeated delivery id sends nothing again');
  const without = source({ [A]: { sessionId: A, activity: 'stopped' } }, false);
  assert.deepEqual(await without.source.deliverAnswer(A, TEXT, { deliveryId: 'd2' }), { outcome: 'submitted' });
  assert.deepEqual(without.sent, [['send', A, TEXT]]);
});

test('a conversation waiting for the user\'s approval or answer still refuses a delivered message', async () => {
  const s = source({ [A]: { sessionId: A, activity: 'waiting', waitingFor: { kind: 'permission', tool: 'bash' } } }, true);
  const r = await s.source.deliverAnswer(A, TEXT, { deliveryId: 'd3' });
  assert.equal(r.outcome, 'notReceived');
  assert.match(r.reason, /bash is waiting for approval/);
  assert.deepEqual(s.sent, []);
});

function core(over = {}) {
  const fns = new Set();
  const c = { features: ['allConversations', 'stewardList'], all: [], stewards: [], asked: [],
    allConversations() { return c.all; }, onDidChangeAllConversations: (fn) => { fns.add(fn); return { dispose: () => fns.delete(fn) }; },
    stewardsOf(sourceId, sessionId) { c.asked.push([sourceId, sessionId]); return c.stewards; },
    fire: () => { for (const fn of [...fns]) fn(); }, listening: () => fns.size, ...over };
  return c;
}

function makeLinks(c, own = []) {
  const opened = { core: [], own: [] };
  const l = links.createConversationLinks({
    on: () => false, active: () => true, own: async () => own,
    openCore: async (t) => { opened.core.push(t); }, openOwn: async (id) => { opened.own.push(id); return true; },
  });
  if (c) l.attach(c);
  return { l, opened };
}

test("the badge's supervisor is found through stewardsOf() for the conversation the message went to, with the links off", async () => {
  const c = core();
  c.stewards = [{ sourceId: 'claude-code', sessionId: SUP, title: 'Fleet lead', open: true, lead: true }];
  const { l, opened } = makeLinks(c);
  assert.equal(await l.openSession(SUP.toUpperCase(), { from: A }), 'agentPlus');
  assert.deepEqual(c.asked, [['opencode-plus', A]]);
  assert.deepEqual(opened.core, [{ sourceId: 'claude-code', sessionId: SUP, title: 'Fleet lead', cwd: '' }]);
});

test("a supervisor the conversation no longer has is found in Agent Plus's list of every conversation", async () => {
  const c = core();
  const { l, opened } = makeLinks(c);
  const opening = l.openSession(SUP, { from: A, waitMs: 2000 });
  await settle();
  assert.equal(c.listening(), 1, 'the links listen to Agent Plus while the list is built');
  c.all = [{ sourceId: 'codex', sessionId: SUP, title: 'Fleet lead', cwd: '/w' }];
  c.fire();
  assert.equal(await opening, 'agentPlus');
  assert.equal(c.listening(), 0, 'and no longer once it is found');
  assert.deepEqual(opened.core, [{ sourceId: 'codex', sessionId: SUP, title: 'Fleet lead', cwd: '/w' }]);
});

test("the badge opens the conversation of the agent the first line names, even when another agent has a conversation with the same id", async () => {
  const c = core();
  const id = 'ses_SupervisorOpen1';
  c.stewards = [{ sourceId: 'codex', sessionId: id, title: 'Not it', open: true, lead: false }, { sourceId: 'opencode-plus', sessionId: id, title: 'OpenCode lead', open: true, lead: true }];
  const own = [{ id, title: 'OpenCode lead', cwd: '/w', lastActiveAt: 1 }];
  const { l, opened } = makeLinks(c, own);
  assert.equal(await l.openSession(id, { from: A, sourceId: 'opencode-plus' }), 'here');
  assert.deepEqual(opened.own, [id]);
  assert.equal(await l.openSession(id, { from: A, sourceId: 'codex' }), 'agentPlus');
  assert.deepEqual(opened.core, [{ sourceId: 'codex', sessionId: id, title: 'Not it', cwd: '' }]);
  assert.equal(await l.openSession(id, { from: A, sourceId: 'claude-code', waitMs: 20 }), 'nowhere', 'no Claude Code conversation of that id');
});

test("a supervisor that is one of this extension's conversations opens here, and openSession() returns 'nowhere' when nothing lists it", async () => {
  const own = [{ id: 'ses_supervisor00001', title: 'OpenCode lead', cwd: '/w', lastActiveAt: 1 }];
  const { l, opened } = makeLinks(core(), own);
  assert.equal(await l.openSession('ses_supervisor00001', { from: A, waitMs: 20 }), 'here');
  assert.deepEqual(opened.own, ['ses_supervisor00001']);
  assert.equal(await l.openSession(SUP, { from: A, waitMs: 20 }), 'nowhere');
  const alone = makeLinks(null);
  assert.equal(await alone.l.openSession(SUP, { from: A }), 'nowhere', 'without Agent Plus only this extension\'s own conversations');
  assert.equal(await alone.l.openSession('', {}), 'nowhere');
});
