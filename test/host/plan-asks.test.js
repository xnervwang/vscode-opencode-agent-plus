// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* A question in a conversation's plan asked after the user's last message (src/host/plan-asks.js), which makes the chat
   tab's dot red while no turn runs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createPlanAsks, asksAfter, dotOf, MAX_DEPTH } = require('../../src/host/plan-asks');

const at = (iso) => Date.parse(iso);
const LAST = at('2026-12-05T10:00:00Z');
const ask = (extra = {}) => ({ title: 'Which name?', state: 'waiting', waitingOn: 'user', question: 'Which name do you want?', asked: '2026-12-05T10:05:00Z', since: '2026-12-05T09:00:00Z', ...extra });

test('a row in waiting or discussing that waits on the user counts when asked after the last message, at any depth', () => {
  assert.equal(asksAfter([ask()], LAST), true);
  assert.equal(asksAfter([ask({ state: 'discussing' })], LAST), true);
  assert.equal(asksAfter([{ title: 'Parent', state: 'doing', children: [{ title: 'Child', state: 'todo', children: [ask()] }] }], LAST), true);
  assert.equal(asksAfter([ask({ asked: '2026-12-05T09:59:00Z' })], LAST), false, 'asked before the last message');
  for (const state of ['todo', 'doing', 'done', 'dropped', 'parked']) assert.equal(asksAfter([ask({ state })], LAST), false, state);
  for (const waitingOn of ['build', 'someone', 'session', 'other', undefined]) assert.equal(asksAfter([ask({ waitingOn })], LAST), false, String(waitingOn));
  assert.equal(asksAfter([ask()], 0), false, 'without the time of the last message nothing counts');
});

test('a row with no question text counts from its since time, and only ISO date strings count as times, as in Agent Plus', () => {
  assert.equal(asksAfter([ask({ question: '', asked: '2026-12-05T10:05:00Z', since: '2026-12-05T09:00:00Z' })], LAST), false);
  assert.equal(asksAfter([ask({ question: undefined, since: '2026-12-05T10:30:00Z' })], LAST), true);
  assert.equal(asksAfter([ask({ asked: undefined, since: '2026-12-05T10:30:00Z' })], LAST), true, 'a question with no asked time');
  assert.equal(asksAfter([ask({ asked: LAST + 60000, since: undefined })], LAST), false, 'a number is not a time here');
  assert.equal(asksAfter([ask({ asked: 'soon', since: 'later' })], LAST), false);
});

test('rows with no title, and the rows under them, do not count; nor do rows deeper than the plan view reads', () => {
  assert.equal(asksAfter([ask({ title: '' })], LAST), false);
  assert.equal(asksAfter([{ title: ' ', state: 'doing', children: [ask()] }], LAST), false);
  let deep = [ask()];
  for (let i = 0; i < MAX_DEPTH; i++) deep = [{ title: `Level ${i}`, state: 'doing', children: deep }];
  assert.equal(asksAfter(deep, LAST), true, `a question ${MAX_DEPTH} rows down`);
  assert.equal(asksAfter([{ title: 'Top', state: 'doing', children: deep }], LAST), false, 'one more row down');
  assert.equal(asksAfter(null, LAST), false);
});

test("the dot: the conversation's activity, red for a question once no turn runs", () => {
  assert.deepEqual(['working', 'waiting', 'background', 'stopped', 'nonsense', undefined].map((a) => dotOf(a, false)), ['working', 'waiting', 'background', 'stopped', 'stopped', 'stopped']);
  assert.deepEqual(['working', 'waiting', 'background', 'stopped'].map((a) => dotOf(a, true)), ['working', 'waiting', 'waiting', 'waiting']);
});

test('the plan file is read only while no turn runs, and read again only after it or the last message changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-asks-'));
  try {
    const id = 'ses_plan0000000000000000a';
    const file = path.join(dir, `${id}.json`);
    const p = createPlanAsks({ dir: () => dir });
    const s = (extra = {}) => ({ sessionId: id, activity: 'stopped', lastUserAt: LAST, ...extra });
    assert.equal(p.asks(s()), false, 'no plan');
    fs.writeFileSync(file, JSON.stringify({ nodes: [ask()] }));
    assert.equal(p.asks(s()), true);
    assert.equal(p.asks(s({ activity: 'background' })), true);
    const read = fs.readFileSync;
    let reads = 0;
    fs.readFileSync = (...a) => { reads++; return read(...a); };
    try {
      assert.equal(p.asks(s()), true);
      assert.equal(reads, 0, 'the same file and the same last message: not read again');
      assert.equal(p.asks(s({ activity: 'working' })), false, 'a turn runs');
      assert.equal(p.asks(s({ activity: 'waiting' })), false, 'red already');
      assert.equal(reads, 0, 'neither reads the plan');
      assert.equal(p.asks(s({ lastUserAt: at('2026-12-05T10:10:00Z') })), false, 'a message after the question');
      assert.equal(reads, 1);
    } finally { fs.readFileSync = read; }
    fs.writeFileSync(file, JSON.stringify({ nodes: [ask({ state: 'done', note: 'answered' })] }));
    assert.equal(p.asks(s()), false, 'answered: the file changed');
    fs.writeFileSync(file, '{"nodes": [');
    assert.equal(p.asks(s({ lastUserAt: LAST - 1 })), false, 'a plan half written');
    assert.equal(p.asks(s({ sessionId: '../x' })), false, 'not a conversation id');
    assert.equal(p.asks(null), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
